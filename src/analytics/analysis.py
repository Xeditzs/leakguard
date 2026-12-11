"""Financial reconciliation and out-of-sample invoice screening for Northbridge Foods."""
import json
import os
import sys
from datetime import date, timedelta
from urllib.parse import quote

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest

def setting(name, default, minimum, maximum):
    value = int(os.environ.get(name, default))
    if not minimum <= value <= maximum:
        raise ValueError(f"{name} must be between {minimum} and {maximum}")
    return value


BASELINE_DAYS = setting("LEAKGUARD_BASELINE_DAYS", 45, 1, 3650)
MIN_TRAIN = setting("LEAKGUARD_MIN_TRAIN", 40, 2, 100000)
FEATURES = ["packs_billed", "sku_count", "mean_pack_price_inr"]
BILLING_RULES = {"rate-mismatch", "quantity-mismatch", "unbilled-dispatch"}


def financials(records, rules, invoices, as_of):
    frame = pd.DataFrame.from_records(records, columns=[
        "rule_id", "source_id", "document_no", "related_id", "customer_id", "customer_name",
        "expected_paise", "recorded_paise", "explanation",
    ])
    # Use Python integers for money throughout, including report-level additions.
    findings = []
    by_rule = {key: {"count": 0, "amount_paise": 0} for key in rules}
    billing = {"underbilled_paise": 0, "overbilled_paise": 0}
    aging = {key: {"count": 0, "amount_paise": 0} for key in ("1-30", "31-60", "61-90", "91+")}
    due_dates = {i["invoice_id"]: i["due_on"] for i in invoices}
    for row in frame.to_dict(orient="records"):
        rule = row["rule_id"]
        difference = int(row["expected_paise"]) - int(row["recorded_paise"])
        amount = abs(difference)
        row.update(kind="sql_finding", difference_paise=difference, amount_paise=amount,
                   evidence_url=f"/api/audit/findings/{rule}/{quote(row['source_id'], safe='')}?as_of={as_of}")
        by_rule[rule]["count"] += 1
        by_rule[rule]["amount_paise"] += amount
        if rule in BILLING_RULES:
            billing["underbilled_paise" if difference > 0 else "overbilled_paise"] += amount
        elif rule == "overdue-balance":
            days = (date.fromisoformat(as_of) - date.fromisoformat(due_dates[row["source_id"]])).days
            if days <= 0:
                raise ValueError("Overdue finding has a future or current due date")
            row["days_overdue"] = days
            bucket = "1-30" if days <= 30 else "31-60" if days <= 60 else "61-90" if days <= 90 else "91+"
            aging[bucket]["count"] += 1
            aging[bucket]["amount_paise"] += amount
        findings.append(row)
    billing["net_billing_gap_paise"] = billing["underbilled_paise"] - billing["overbilled_paise"]
    return {"finding_count": len(findings), "by_rule": by_rule, "billing": billing,
            "overdue_by_days": aging, "findings": findings}


def screen_invoices(records, as_of):
    model_info = {"algorithm": "Isolation Forest", "features": FEATURES, "seed": 42,
                  "baseline_days": BASELINE_DAYS, "min_training_invoices": MIN_TRAIN,
                  "training_tail_fraction": 0.05, "training_invoices": 0, "scored_invoices": 0,
                  "status": "insufficient_history"}
    result = {"model": model_info, "alert_count": 0, "alerts": []}
    if not records:
        return result
    data = pd.DataFrame.from_records(records).sort_values(["issued_on", "invoice_id"]).reset_index(drop=True)
    start = date.fromisoformat(data["issued_on"].min())
    cutoff = start + timedelta(days=BASELINE_DAYS)
    train_mask = data["issued_on"] < cutoff.isoformat()
    data["sku_count"] = pd.to_numeric(data["sku_count"])
    data["mean_pack_price_inr"] = data["billed_paise"] / (100 * data["packs_billed"])
    train = data.loc[train_mask, FEATURES]
    later = data.loc[~train_mask]
    model_info.update(training_invoices=len(train), baseline_start=start.isoformat(),
                      scoring_starts=cutoff.isoformat())
    if as_of < cutoff.isoformat() or len(train) < MIN_TRAIN or len(train.drop_duplicates()) < 2:
        return result
    if later.empty:
        model_info["status"] = "no_later_invoices"
        return result
    forest = IsolationForest(n_estimators=120, max_samples=min(256, len(train)),
                             random_state=42, n_jobs=1, contamination=0.05)
    forest.fit(np.log1p(train))
    scores = -forest.score_samples(np.log1p(later[FEATURES]))
    threshold = -float(forest.offset_)
    model_info.update(status="scored", scored_invoices=len(later), threshold=round(threshold, 8))
    medians = train.median()
    quartiles = train.quantile([0.25, 0.75])
    for (_, row), score in zip(later.iterrows(), scores):
        if score <= threshold:
            continue
        comparisons = []
        for feature in FEATURES:
            comparisons.append({"feature": feature, "observed": round(float(row[feature]), 2),
                                "baseline_median": round(float(medians[feature]), 2),
                                "baseline_q1": round(float(quartiles.at[0.25, feature]), 2),
                                "baseline_q3": round(float(quartiles.at[0.75, feature]), 2)})
        result["alerts"].append({
            "kind": "model_review", "invoice_id": row["invoice_id"], "invoice_no": row["invoice_no"],
            "issued_on": row["issued_on"], "customer_id": row["customer_id"], "customer_name": row["customer_name"],
            "invoice_value_paise": int(row["billed_paise"]), "anomaly_score": round(float(score), 8),
            "comparisons": comparisons,
            "evidence_url": f"/api/invoices/{quote(row['invoice_id'], safe='')}?as_of={as_of}",
        })
    result["alerts"].sort(key=lambda a: (-a["anomaly_score"], a["invoice_id"]))
    result["alert_count"] = len(result["alerts"])
    return result


def analyze(snapshot):
    as_of = snapshot["as_of"]
    invoices = snapshot["invoices"]
    return {"as_of": as_of, "currency": "INR", "canonical_invoices": len(invoices),
            "financial": financials(snapshot["findings"], snapshot["rules"], invoices, as_of),
            "screening": screen_invoices(invoices, as_of)}


if __name__ == "__main__":
    json.dump(analyze(json.load(sys.stdin)), sys.stdout, allow_nan=False)
