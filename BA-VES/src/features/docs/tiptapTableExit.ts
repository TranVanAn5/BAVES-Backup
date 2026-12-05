import type { Editor } from "@tiptap/core";

/** Insert a blank paragraph right after the current table and move the cursor there. */
export function exitTable(editor: Editor | null | undefined): boolean {
  if (!editor) return false;
  const { state } = editor;
  const $from = state.selection.$from;

  let tableDepth = -1;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name === "table") {
      tableDepth = depth;
      break;
    }
  }
  if (tableDepth < 0) return false;

  const posAfter = $from.after(tableDepth);
  return editor
    .chain()
    .insertContentAt(posAfter, { type: "paragraph" })
    .setTextSelection(posAfter + 1)
    .focus()
    .run();
}
