import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  STRUCT_TREE_ROOT_PLACEHOLDER_ID,
  type PdfRenderContext,
} from "./canvas.js";

/** Serializa páginas, flujos de contenido y árbol `/StructTreeRoot` en un documento PDF 1.4 válido. */
export function serializeTaggedPdfDocument(ctx: PdfRenderContext): Buffer {
  const { docNode, pages, structNodes } = ctx;
  const fixedObjectCount = 5;
  const pageObjIds: number[] = [];
  const contentObjIds: number[] = [];
  let cursorId = fixedObjectCount + 1;
  for (let i = 0; i < pages.length; i += 1) {
    pageObjIds.push(cursorId++);
    contentObjIds.push(cursorId++);
  }

  const structTreeRootObjId = cursorId++;
  const parentTreeObjId = cursorId++;
  const structObjIdForIndex = (idx: number): number => cursorId + idx;
  cursorId += structNodes.length;

  const pageParentMaps = pages.map(() => new Map<number, number>());
  for (const node of structNodes) {
    if (node.pageIndex !== undefined && node.mcid !== undefined) {
      pageParentMaps[node.pageIndex]?.set(node.mcid, structObjIdForIndex(node.id));
    }
  }

  const objects: string[] = [];
  objects.push(
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R /MarkInfo << /Marked true >> /StructTreeRoot ${structTreeRootObjId} 0 R >>\nendobj`,
  );
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjIds.length} >>\nendobj`,
  );
  objects.push(
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj`,
  );
  objects.push(
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj`,
  );
  objects.push(
    `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>\nendobj`,
  );

  for (let i = 0; i < pages.length; i += 1) {
    const pObjId = pageObjIds[i]!;
    const cObjId = contentObjIds[i]!;
    const stream = pages[i]!.ops.join("\n");
    objects.push(
      `${pObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /StructParents ${i} /Tabs /S /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${cObjId} 0 R >>\nendobj`,
    );
    const streamByteLength = Buffer.byteLength(stream, "latin1");
    objects.push(
      `${cObjId} 0 obj\n<< /Length ${streamByteLength} >>\nstream\n${stream}\nendstream\nendobj`,
    );
  }

  const docObjId = structObjIdForIndex(docNode.id);
  objects.push(
    `${structTreeRootObjId} 0 obj\n<< /Type /StructTreeRoot /K [${docObjId} 0 R] /ParentTree ${parentTreeObjId} 0 R /ParentTreeNextKey ${pages.length} >>\nendobj`,
  );

  const numsEntries = pageParentMaps.map((mcidMap, pageIdx) => {
    const maxMcid = mcidMap.size > 0 ? Math.max(...mcidMap.keys()) : -1;
    const refs: string[] = [];
    for (let m = 0; m <= maxMcid; m += 1) {
      const ownerId = mcidMap.get(m);
      refs.push(ownerId !== undefined ? `${ownerId} 0 R` : "null");
    }
    return `${pageIdx} [${refs.join(" ")}]`;
  });
  objects.push(`${parentTreeObjId} 0 obj\n<< /Nums [${numsEntries.join(" ")}] >>\nendobj`);

  for (const node of structNodes) {
    const objId = structObjIdForIndex(node.id);
    const parentObjId =
      node.parentId === STRUCT_TREE_ROOT_PLACEHOLDER_ID
        ? structTreeRootObjId
        : structObjIdForIndex(node.parentId);
    const parts: string[] = [`/Type /StructElem`, `/S /${node.tag}`, `/P ${parentObjId} 0 R`];
    if (node.colSpan && node.colSpan > 1) {
      parts.push(`/A << /O /Table /ColSpan ${node.colSpan} >>`);
    }
    if (node.pageIndex !== undefined && node.mcid !== undefined) {
      parts.push(`/Pg ${pageObjIds[node.pageIndex]!} 0 R`);
      parts.push(`/K ${node.mcid}`);
    } else if (node.childrenIds.length > 0) {
      parts.push(
        `/K [${node.childrenIds.map((cid) => `${structObjIdForIndex(cid)} 0 R`).join(" ")}]`,
      );
    }
    objects.push(`${objId} 0 obj\n<< ${parts.join(" ")} >>\nendobj`);
  }

  const pdfHeader = "%PDF-1.4\n";
  const bodyChunks: string[] = [pdfHeader];
  let byteOffset = Buffer.byteLength(pdfHeader, "latin1");
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(byteOffset);
    const chunk = `${obj}\n`;
    bodyChunks.push(chunk);
    byteOffset += Buffer.byteLength(chunk, "latin1");
  }

  const xrefOffset = byteOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]!).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(bodyChunks.join("") + xref + trailer, "latin1");
}
