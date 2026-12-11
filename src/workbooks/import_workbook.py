"""Validate a local .xlsx upload and build a ledger from the sample schema."""
import sys
from pathlib import Path
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "examples" / "ledger"))
from load import build

if __name__ == "__main__":
    source, destination = map(Path, sys.argv[1:])
    try:
        with ZipFile(source) as archive:
            if len(archive.infolist()) > 1000 or sum(i.file_size for i in archive.infolist()) > 60_000_000:
                raise ValueError("Workbook exceeds the import size limit.")
            if "xl/workbook.xml" not in archive.namelist():
                raise ValueError("Choose an Excel .xlsx workbook.")
        build(source, destination)
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
