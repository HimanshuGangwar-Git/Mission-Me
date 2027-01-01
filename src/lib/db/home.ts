// Data access for Home & Documents: renewals, warranties, chores, travel plans, shopping lists and documents.

import { DOCUMENT_FILE, safeFileName } from "../files";
import type { DocumentRow, HomeItemRow, ShoppingItemRow } from "../types";
import { newId, unwrap, type Db, type Result } from "./data";
import { removeFile, signedFileUrl, uploadFile } from "./files";

export type HomeData = { items: HomeItemRow[]; shopping: ShoppingItemRow[]; documents: DocumentRow[] };

/** Everything on the Home screen that is not deleted. */
export async function loadHome(db: Db, userId: string): Promise<HomeData> {
  const [items, shopping, documents] = await Promise.all([
    db.from("home_items").select("*").eq("user_id", userId).is("deleted_at", null).order("created_at", { ascending: true }).limit(1000),
    db.from("shopping_items").select("*").eq("user_id", userId).is("deleted_at", null).order("sort_order", { ascending: true }).limit(2000),
    db.from("documents").select("*").eq("user_id", userId).is("deleted_at", null).order("created_at", { ascending: false }).limit(1000),
  ]);
  return {
    items: unwrap(items as Result<HomeItemRow[]>),
    shopping: unwrap(shopping as Result<ShoppingItemRow[]>),
    documents: unwrap(documents as Result<DocumentRow[]>),
  };
}

// ---------- Renewals, warranties, chores and travel ----------

export type HomeItemInput = {
  id?: string;
  kind: HomeItemRow["kind"];
  title: string;
  notes: string;
  item_date: string | null;
  end_date: string | null;
  repeat_every_days: number | null;
};

export async function saveHomeItem(db: Db, userId: string, input: HomeItemInput): Promise<string> {
  const id = input.id ?? newId();
  unwrap((await db.from("home_items").upsert({ ...input, id, user_id: userId, deleted_at: null })) as Result<unknown>);
  return id;
}

export async function updateHomeItem(db: Db, id: string, patch: Partial<Omit<HomeItemRow, "id">>): Promise<void> {
  unwrap((await db.from("home_items").update(patch).eq("id", id)) as Result<unknown>);
}

export async function setHomeItemDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  await updateHomeItem(db, id, { deleted_at: deleted ? new Date().toISOString() : null });
}

export async function setHomeItemArchived(db: Db, id: string, archived: boolean): Promise<void> {
  await updateHomeItem(db, id, { archived });
}

// ---------- Shopping lists ----------

export type ShoppingInput = { id?: string; list_name: string; name: string; quantity: string; sort_order: number };

export async function saveShoppingItem(db: Db, userId: string, input: ShoppingInput): Promise<string> {
  const id = input.id ?? newId();
  unwrap((await db.from("shopping_items").upsert({ ...input, id, user_id: userId, deleted_at: null })) as Result<unknown>);
  return id;
}

export async function setShoppingDone(db: Db, id: string, done: boolean): Promise<void> {
  unwrap((await db.from("shopping_items").update({ done }).eq("id", id)) as Result<unknown>);
}

export async function setShoppingDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  unwrap((await db.from("shopping_items").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id)) as Result<unknown>);
}

// ---------- Documents ----------

export type FileDetails = { path: string; name: string; type: string; size: number };

export type DocumentInput = {
  id?: string;
  title: string;
  category: DocumentRow["category"];
  expires_on: string | null;
  notes: string;
  home_item_id: string | null;
  /** Leave undefined to keep the file that is already there. */
  file?: FileDetails | null;
};

export async function saveDocument(db: Db, userId: string, input: DocumentInput): Promise<string> {
  const id = input.id ?? newId();
  const { file, ...fields } = input;
  const fileFields =
    file === undefined
      ? {}
      : file === null
        ? { file_path: null, file_name: "", file_type: "", file_size: null }
        : { file_path: file.path, file_name: safeFileName(file.name), file_type: file.type, file_size: file.size };
  unwrap((await db.from("documents").upsert({ ...fields, id, user_id: userId, ...fileFields, deleted_at: null })) as Result<unknown>);
  return id;
}

export async function setDocumentDeleted(db: Db, id: string, deleted: boolean): Promise<void> {
  unwrap((await db.from("documents").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("id", id)) as Result<unknown>);
}

/** Uploads a document file into the user's folder. Removed again if saving the record fails. */
export async function uploadDocumentFile(db: Db, userId: string, file: File): Promise<string> {
  return uploadFile(db, userId, DOCUMENT_FILE, file);
}

export async function removeDocumentFile(db: Db, path: string): Promise<void> {
  await removeFile(db, DOCUMENT_FILE, path);
}

/**
 * Saves a document and, when a new file is given, uploads it first. If the record cannot be saved, the new file is
 * removed again. A file that is replaced is removed once the record points at the new one.
 */
export async function saveDocumentWithFile(db: Db, userId: string, input: Omit<DocumentInput, "file">, newFile: File | null): Promise<string> {
  if (!newFile) return saveDocument(db, userId, input);
  const previous = input.id ? await currentFilePath(db, input.id) : null;
  const path = await uploadDocumentFile(db, userId, newFile);
  let id: string;
  try {
    id = await saveDocument(db, userId, {
      ...input,
      file: { path, name: newFile.name, type: newFile.type, size: newFile.size },
    });
  } catch (error) {
    await removeDocumentFile(db, path).catch(() => undefined);
    throw error;
  }
  if (previous && previous !== path) await removeDocumentFile(db, previous).catch(() => undefined);
  return id;
}

async function currentFilePath(db: Db, id: string): Promise<string | null> {
  const res = await db.from("documents").select("file_path").eq("id", id).maybeSingle();
  return unwrap(res as Result<{ file_path: string | null } | null>)?.file_path ?? null;
}

export async function documentFileUrl(db: Db, path: string): Promise<string> {
  return signedFileUrl(db, DOCUMENT_FILE, path);
}
