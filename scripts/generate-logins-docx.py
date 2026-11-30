"""
Generate 'CHAK Timesheet Portal - Login Credentials.docx'.

One Word document containing every account in data/users.json, grouped by role:
Staff, Facility In-Charge, County Rep, Program HR and Finance.
"""

import json
import os
from datetime import date

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
USERS_FILE = os.path.join(BASE, "data", "users.json")
OUT = os.path.join(BASE, "CHAK Timesheet Portal - Login Credentials.docx")

# ── Palette ───────────────────────────────────────────────────────────────
PRIMARY = RGBColor(0x1F, 0x4E, 0x78)
ACCENT = RGBColor(0x0D, 0x94, 0x88)
GRAY = RGBColor(0x64, 0x74, 0x8B)
RED = RGBColor(0xB9, 0x1C, 0x1C)
HDR_FILL = "1F4E78"
ZEBRA_FILL = "F1F5F9"
WARN_FILL = "FEF3C7"

# Order matters: this is how the sections appear in the document.
ROLE_SECTIONS = [
    ("staff", "Staff", "Log timesheets, track work hours and request leave."),
    (
        "facility_incharge",
        "Facility In-Charge",
        "Review and first-level approve the timesheets submitted by staff in their facility.",
    ),
    (
        "county_rep",
        "County Representative",
        "County-level review and approval of timesheets from all facilities in the county.",
    ),
    (
        "program_hr",
        "Program HR",
        "Final approval, employee master data and HR change requests.",
    ),
    (
        "finance",
        "Finance",
        "Payroll-facing view of approved timesheets and leave forms.",
    ),
]


# ── helpers ───────────────────────────────────────────────────────────────
def shade(cell, hex_fill):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:fill"), hex_fill)
    tcPr.append(shd)


def cell_text(cell, text, bold=False, size=8.5, color=None, align=None, mono=False):
    cell.text = ""
    p = cell.paragraphs[0]
    p.paragraph_format.space_before = Pt(1)
    p.paragraph_format.space_after = Pt(1)
    if align is not None:
        p.alignment = align
    run = p.add_run(str(text))
    run.bold = bold
    run.font.size = Pt(size)
    if color is not None:
        run.font.color.rgb = color
    if mono:
        run.font.name = "Consolas"
        run._element.rPr.rFonts.set(qn("w:eastAsia"), "Consolas")


def repeat_header(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:tblHeader")
    el.set(qn("w:val"), "true")
    trPr.append(el)


def keep_row_together(row):
    trPr = row._tr.get_or_add_trPr()
    el = OxmlElement("w:cantSplit")
    el.set(qn("w:val"), "true")
    trPr.append(el)


def heading(doc, text, size=15, color=PRIMARY, before=16, after=6, rule=False):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(text)
    r.bold = True
    r.font.size = Pt(size)
    r.font.color.rgb = color
    if rule:
        pPr = p._p.get_or_add_pPr()
        pBdr = OxmlElement("w:pBdr")
        bottom = OxmlElement("w:bottom")
        bottom.set(qn("w:val"), "single")
        bottom.set(qn("w:sz"), "8")
        bottom.set(qn("w:space"), "2")
        bottom.set(qn("w:color"), "1F4E78")
        pBdr.append(bottom)
        pPr.append(pBdr)
    return p


def para(doc, text, size=10, color=None, bold=False, italic=False, after=4, align=None):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(after)
    if align is not None:
        p.alignment = align
    r = p.add_run(text)
    r.bold = bold
    r.italic = italic
    r.font.size = Pt(size)
    if color is not None:
        r.font.color.rgb = color
    return p


def build_table(doc, headers, rows, widths):
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False

    hdr = table.rows[0]
    repeat_header(hdr)
    for i, h in enumerate(headers):
        cell_text(
            hdr.cells[i],
            h,
            bold=True,
            size=8.5,
            color=RGBColor(0xFF, 0xFF, 0xFF),
            align=WD_ALIGN_PARAGRAPH.CENTER,
        )
        shade(hdr.cells[i], HDR_FILL)

    for idx, row in enumerate(rows):
        tr = table.add_row()
        keep_row_together(tr)
        for i, value in enumerate(row):
            mono = headers[i] in ("Username (Email)", "Password")
            align = (
                WD_ALIGN_PARAGRAPH.CENTER
                if headers[i] in ("No.", "Password")
                else None
            )
            cell_text(tr.cells[i], value, size=8.5, align=align, mono=mono)
            if idx % 2 == 1:
                shade(tr.cells[i], ZEBRA_FILL)

    for row in table.rows:
        for i, w in enumerate(widths):
            row.cells[i].width = Inches(w)
    return table


# ── load data ─────────────────────────────────────────────────────────────
users = json.load(open(USERS_FILE, encoding="utf-8"))
by_role = {}
for rec in users.values():
    by_role.setdefault(rec.get("role", ""), []).append(rec)

for role_group in by_role.values():
    role_group.sort(key=lambda r: (r.get("name") or "").lower())

# ── document ──────────────────────────────────────────────────────────────
doc = Document()

section = doc.sections[0]
section.orientation = WD_ORIENT.LANDSCAPE
section.page_width, section.page_height = section.page_height, section.page_width
section.top_margin = Inches(0.6)
section.bottom_margin = Inches(0.6)
section.left_margin = Inches(0.6)
section.right_margin = Inches(0.6)

normal = doc.styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(10)
normal.element.rPr.rFonts.set(qn("w:eastAsia"), "Calibri")

# ── cover ─────────────────────────────────────────────────────────────────
for _ in range(2):
    doc.add_paragraph()

para(
    doc,
    "CHAK TIMESHEET PORTAL",
    size=11,
    color=ACCENT,
    bold=True,
    after=2,
    align=WD_ALIGN_PARAGRAPH.CENTER,
)
para(
    doc,
    "Login Credentials",
    size=30,
    color=PRIMARY,
    bold=True,
    after=6,
    align=WD_ALIGN_PARAGRAPH.CENTER,
)
para(
    doc,
    "Staff  \u2022  Facility In-Charge  \u2022  County Representative  \u2022  Program HR  \u2022  Finance",
    size=10.5,
    color=GRAY,
    after=18,
    align=WD_ALIGN_PARAGRAPH.CENTER,
)

summary_rows = []
total = 0
for key, label, _ in ROLE_SECTIONS:
    n = len(by_role.get(key, []))
    total += n
    summary_rows.append((label, n))
summary_rows.append(("All accounts", total))

build_table(
    doc,
    ["Role", "Accounts"],
    [(label, str(n)) for label, n in summary_rows],
    [3.6, 1.4],
)

para(doc, "", after=10)

# confidentiality box
warn = doc.add_table(rows=1, cols=1)
warn.style = "Table Grid"
warn.autofit = False
warn.alignment = WD_TABLE_ALIGNMENT.CENTER
wc = warn.rows[0].cells[0]
wc.width = Inches(5.0)
shade(wc, WARN_FILL)
wc.text = ""
wp = wc.paragraphs[0]
wp.alignment = WD_ALIGN_PARAGRAPH.CENTER
wr = wp.add_run("CONFIDENTIAL \u2014 HANDLE WITH CARE")
wr.bold = True
wr.font.size = Pt(10)
wr.font.color.rgb = RED
wp2 = wc.add_paragraph()
wp2.alignment = WD_ALIGN_PARAGRAPH.CENTER
wr2 = wp2.add_run(
    "These are live sign-in credentials. Store securely and share only with the "
    "named individual. Do not commit this file to a public repository."
)
wr2.font.size = Pt(8.5)
wr2.font.color.rgb = GRAY

para(doc, "", after=6)
para(
    doc,
    f"Generated {date.today().strftime('%d %B %Y')}  \u2022  Source: data/users.json",
    size=8.5,
    color=GRAY,
    italic=True,
    align=WD_ALIGN_PARAGRAPH.CENTER,
)

# ── how to sign in ────────────────────────────────────────────────────────
doc.add_page_break()
heading(doc, "How to Sign In", rule=True)
for line in [
    "1.  Open the CHAK Timesheet Portal login page.",
    "2.  Enter the Username (Email) and Password exactly as printed in this document \u2014 both are case-sensitive.",
    "3.  Click Sign In. There is no role to choose: the portal reads your role from your account and opens the correct dashboard automatically.",
    "4.  If sign-in fails, check for stray spaces and confirm you are using the email address, not your name.",
]:
    para(doc, line, size=10, after=5)

para(doc, "", after=6)
heading(doc, "Notes", size=12, color=ACCENT, before=10)
for line in [
    "\u2022  A Facility In-Charge sees only the staff attached to their own facility.",
    "\u2022  A County Representative sees every facility within their county.",
    "\u2022  Program HR and Finance see all counties.",
    "\u2022  Contact Program HR if a password needs to be reset or an account is missing.",
]:
    para(doc, line, size=9.5, color=GRAY, after=4)

# ── one section per role ──────────────────────────────────────────────────
for key, label, blurb in ROLE_SECTIONS:
    records = by_role.get(key, [])
    if not records:
        continue

    doc.add_page_break()
    heading(doc, f"{label}  \u2014  {len(records)} account{'s' if len(records) != 1 else ''}", rule=True)
    para(doc, blurb, size=9.5, color=GRAY, italic=True, after=8)

    if key in ("county_rep",):
        headers = ["No.", "Name", "Username (Email)", "Password", "County", "Job Title"]
        widths = [0.45, 2.0, 2.7, 1.5, 1.0, 2.2]
        rows = [
            (
                str(i + 1),
                r.get("name", ""),
                r.get("email", ""),
                r.get("password", ""),
                r.get("county", ""),
                r.get("jobTitle", ""),
            )
            for i, r in enumerate(records)
        ]
    elif key == "program_hr" or key == "finance":
        headers = ["No.", "Name", "Username (Email)", "Password", "Job Title", "County"]
        widths = [0.45, 2.0, 2.7, 1.5, 2.0, 1.0]
        rows = [
            (
                str(i + 1),
                r.get("name", ""),
                r.get("email", ""),
                r.get("password", ""),
                r.get("jobTitle", "") or "\u2014",
                r.get("county", "") or "All",
            )
            for i, r in enumerate(records)
        ]
    else:
        headers = [
            "No.",
            "Name",
            "Username (Email)",
            "Password",
            "Facility",
            "County",
            "Job Title",
        ]
        widths = [0.45, 1.8, 2.5, 1.4, 2.3, 0.9, 1.5]
        rows = [
            (
                str(i + 1),
                r.get("name", ""),
                r.get("email", ""),
                r.get("password", ""),
                r.get("facility", "") or "\u2014",
                r.get("county", "") or "\u2014",
                r.get("jobTitle", "") or "\u2014",
            )
            for i, r in enumerate(records)
        ]

    build_table(doc, headers, rows, widths)

# ── footer ────────────────────────────────────────────────────────────────
footer = doc.sections[0].footer
fp = footer.paragraphs[0]
fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
fr = fp.add_run("CHAK Timesheet Portal \u2014 Login Credentials  \u2022  Confidential")
fr.font.size = Pt(8)
fr.font.color.rgb = GRAY

doc.save(OUT)
print("WROTE:", OUT)
print("accounts:", total)
for key, label, _ in ROLE_SECTIONS:
    print(f"  {label}: {len(by_role.get(key, []))}")
