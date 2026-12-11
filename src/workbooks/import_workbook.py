"""Validate an Excel ledger or a ZIP of named CSV registers."""
import csv
import sys
from io import TextIOWrapper
from pathlib import Path
from zipfile import ZipFile
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "examples" / "ledger"))
from load import TABLES, build


def convert_csv(archive, dest):
    names = archive.namelist()
    book = Workbook(write_only=True)
    for table in TABLES:
        name = table + ".csv"
        if names.count(name) != 1:
            raise ValueError(f"Include exactly one {name} at the top level of the ZIP.")
        sheet = book.create_sheet(table)
        with archive.open(name) as member, TextIOWrapper(member, encoding="utf-8-sig", newline="") as stream:
            for number, row in enumerate(csv.reader(stream, strict=True), 1):
                if number > 200000 or len(row) > 100:
                    raise ValueError(f"{name} exceeds supported register dimensions.")
                cells = []
                for value in row:
                    cell = WriteOnlyCell(sheet,value=value or None)
                    if value:
                        cell.data_type = "s"
                    cells.append(cell)
                sheet.append(cells)
    book.save(dest)


if __name__ == "__main__":
    source, destination = map(Path, sys.argv[1:])
    try:
        with ZipFile(source) as archive:
            if len(archive.infolist()) > 1000 or sum(i.file_size for i in archive.infolist()) > 60_000_000:
                raise ValueError("Workbook exceeds the expanded import size limit.")
            if source.suffix == ".zip":
                source = destination / "converted.xlsx"
                convert_csv(archive, source)
            elif "xl/workbook.xml" not in archive.namelist():
                raise ValueError("Choose an Excel .xlsx workbook.")
        build(source, destination)
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
