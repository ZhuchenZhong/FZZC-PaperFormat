"""Disposable, anchored DOCX copies for the browser comparison renderer."""

from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from fzzc_paperformat_engine.selfcheck.conversion import normalize_word
from lxml import etree

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def preview_document(path: Path, *, paragraph_map: dict[str, str | None] | None = None) -> bytes:
    # DOC uploads use the same normalized source as the checker/corrector.
    source = normalize_word(path)
    paragraph_map = paragraph_map or {}
    output = BytesIO()
    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    with ZipFile(source) as original, ZipFile(output, "w", ZIP_DEFLATED) as preview:
        for entry in original.infolist():
            payload = original.read(entry)
            if entry.filename == "word/document.xml":
                root = etree.fromstring(payload, parser)
                body = root.find(W + "body")
                if body is None:
                    raise ValueError("文档中没有可预览的正文")
                # Only these in-memory copies change. Existing downloads retain
                # their bookmarks, relationships, comments and package bytes.
                for node in list(root.iter(W + "bookmarkStart")) + list(
                    root.iter(W + "bookmarkEnd")
                ):
                    node.getparent().remove(node)
                bookmark_id = 0
                section = 1
                section_start = True
                for index, paragraph in enumerate(body.iter(W + "p"), 1):
                    # The comparison view uses the corrected paragraph IDs.
                    # A deleted TOC entry has no counterpart on the right.
                    pid = paragraph_map.get(f"p{index}", f"p{index}")
                    anchors = [f"zc_diff_{pid}"] if pid else []
                    if section_start:
                        anchors.append(f"zc_diff_s{section}")
                        section_start = False
                    for name in anchors:
                        bookmark_id += 1
                        start = etree.Element(W + "bookmarkStart")
                        start.set(W + "id", str(bookmark_id))
                        start.set(W + "name", name)
                        end = etree.Element(W + "bookmarkEnd")
                        end.set(W + "id", str(bookmark_id))
                        offset = int(paragraph.find(W + "pPr") is not None)
                        paragraph.insert(offset, start)
                        paragraph.insert(offset + 1, end)
                    if paragraph.find(f"{W}pPr/{W}sectPr") is not None:
                        section += 1
                        section_start = True
                payload = etree.tostring(root, xml_declaration=True, encoding="UTF-8")
            elif entry.filename.endswith(".rels"):
                root = etree.fromstring(payload, parser)
                # No remote images, linked templates, or navigable hyperlinks.
                for relationship in list(root):
                    if relationship.get("TargetMode", "").lower() == "external":
                        root.remove(relationship)
                payload = etree.tostring(root, xml_declaration=True, encoding="UTF-8")
            preview.writestr(entry, payload)
    return output.getvalue()
