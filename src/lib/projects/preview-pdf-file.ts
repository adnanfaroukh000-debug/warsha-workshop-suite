export async function projectPdfFile(
  company: string,
  project: string,
  hash: string,
  file?: File,
): Promise<File> {
  if (import.meta.env.MODE !== "warsha-isolated")
    throw new Error("Preview only");
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open("warsha-isolated-project-files", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("files");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => resolve(opening.result);
  });
  try {
    return await new Promise<File>((resolve, reject) => {
      const tx = db.transaction("files", file ? "readwrite" : "readonly");
      const store = tx.objectStore("files");
      const key = [company, project, hash];
      const request = file ? store.put(file, key) : store.get(key);
      tx.oncomplete = () => {
        const saved = file ?? request.result;
        if (saved instanceof File) resolve(saved);
        else reject(new Error("File unavailable"));
      };
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
