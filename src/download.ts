/** Shared by the workbench's active-file download and capstone sketch export. */
export function downloadSourceFile(source: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/plain' }));
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
