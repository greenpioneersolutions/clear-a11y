---
id: fix-patch
version: 1
---

Task: fix the accessibility problems in "problems", found at line "line" of "file". "source" shows that file around the line; "source.firstLine" is the line number of its first line. Use "howToFix" and the "correctPattern" files (correct code from Clear A11Y's sample repos, which produce no findings) as the reference for a correct result. Fix every listed problem with one small change at that place and change nothing else. When the fix needs text only a person knows (what an image shows, what a control is called), write the most likely text from the code around it, or answer "skip" when there is none.

Fields: file, line, language, problems (ruleId, wcag, message, fix), howToFix, correctPattern (path, code), source (firstLine, text).

{{page_data}}
