# Project-specific requirements

## Default procedures and durations

The latest user instruction makes `扶余一号-项目全流程分解（按施工工序划分） 20260426.xlsx`
the default procedure/duration source for all four unit-project types. Canonical
file: `E:/中车扶余数字孪生/00工作区/扶余一号-项目全流程分解（按施工工序划分） 20260426.xlsx`,
SHA-256 `051e43ee3ad80409bccd57b2fc69f92ee1e17b3ec6fec7a5c73d6739b95a1b92`.
It contains 92 procedures: wind 24, roads 17, collector 21, substation 30.
80 durations are supplied. The user explicitly chose to keep the other 12
blank or slash values unfilled; never replace them with 0, 1 or invented values.
Preserve 0.5-day precision. The source is a procedure list, not a verified
precedence network; label template sequencing as assumptions to be reviewed.
`data/workflow-defaults.json` is the derived built-in catalog. Preserve user
overrides and existing detailed references during upgrades.

## Detailed substation network reference

The user's detailed substation schedule reference is
`00126.xlsx` (Sheet1, A1:F192; 191 records). The verified local source is
`E:/中车扶余数字孪生/00工作区/00126.xlsx`, SHA-256
`a6db118dfb42023d4cc709f2488543c8e7f115ec2dc9374941e16ce823cea2db`.
This workspace path was reaffirmed by the user. The older root-level copy has
the same hash; use the workspace file as the canonical source going forward.
Use the workbook's work breakdown, procedure names, durations in working days,
and planned dates. Do not silently replace these with the old seven-step,
one-day placeholder substation skeleton or invented durations. Keep project
adjustments distinct from the source baseline.

The user explicitly confirmed that predecessor/successor numbers are IDs from
the original scheduling software, NOT Excel row numbers. The supplied export
does not contain a work-ID column. Some relationship text is incomplete.
Do not guess the ID-to-row mapping, infer missing links from dates, or claim
that a verified default dependency network has been restored. Obtain a complete
ID mapping and untruncated dependency text before activating this baseline as
an automatically calculated default. Keep summary rows distinct from work
activities to avoid double-counting durations. Preserve SS/FS relationship
types and working-day/calendar semantics rather than silently converting all
links to zero-lag FS links.

The unchanged source and extracted reference catalog remain local; publishing
the source workbook was not requested. See `docs/substation-baseline.md` for
implementation status and the local baseline files.
