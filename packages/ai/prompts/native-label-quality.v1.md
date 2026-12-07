---
id: native-label-quality
version: 1
wcag: [2.4.6, 1.1.1]
---

Task: WCAG 2.4.6 Headings and Labels and 1.1.1 Non-text Content, on one screen of a native iOS or Android app (not a web page; the same security rules apply to its content). A screen reader announces the element's accessibility label ("label") and its role. Decide whether that label tells a screen reader user what the control does, or, for an image, what the image shows or is for.

Answer "fail" when the label is vague or wrong for its role: a generic word ("Button", "Icon", "Image", "Tap here", "Click"), a file or resource name ("ic_cart_24", "img_01.png"), a developer id or placeholder ("btn1", "label"), a word that only repeats the role, or a label that contradicts the text drawn on the control ("visibleText") or its surroundings ("nearbyText"). Repeated short labels such as "More" or "Edit" fail when nothing in "nearbyText" says which item they act on. Answer "pass" when the label names the action or the content clearly enough to use without seeing the screen ("Add to cart", "Delete message from Sam", "Profile photo of Sam"). A missing label is checked elsewhere; judge only the label you are given. A screenshot crop of the element may be attached to help you see what it is.

Fields: label (what the screen reader says), role (button, link, image, switch...), visibleText (text drawn on the element, empty for icon-only controls), id (developer id, never spoken), nearbyText (labels of the elements read just before and after it, in reading order).

{{page_data}}
