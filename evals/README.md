# Skill evals

Small apps written by hand for this repository, each with the findings a correct review must report
(`expected.json` `findings`) and the ones it must not (`mustNotReport`). They are for checking that
the skill still does its job after a change. They are not a precision measurement: that is done on
projects the skill's authors have never seen.

To run one: give a coding agent only the case folder and `skills/file-review/SKILL.md`, ask it to
"run the file-review skill on this folder", save its answer to a file, then:

    node tools/score-eval.mjs evals/cases/<case> <answer.md>

A finding counts when the answer names its rule id and its file. A `mustNotReport` entry fails the case
when the answer names that rule id with that file outside the Notes section.
