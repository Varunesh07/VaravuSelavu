import {getDatabase} from '../db'
import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystemLegacy from 'expo-file-system/legacy';
import * as FileSystemNew from 'expo-file-system';

const fsAny: any = FileSystemLegacy || FileSystemNew;
const StorageAccessFramework =
  (FileSystemLegacy as any)?.StorageAccessFramework ||
  (FileSystemNew as any)?.StorageAccessFramework;

export const BACKUP_PHOTO_PREFIX = 'varavuselavu-photo-';

function getBase64Encoding(): string {
  return fsAny?.EncodingType?.Base64 || 'base64';
}

/**
 * Extracts just the filename (e.g. "tx_1734_abc.jpg") from a photo URI or path.
 */
export function getMemoryPhotoFilename(uri?: string | null): string | null {
  if (!uri) return null;
  const decoded = (() => {
    try {
      return decodeURIComponent(uri);
    } catch {
      return uri;
    }
  })();
  const clean = decoded.split('?')[0];
  const parts = clean.split(/[\\/]/);
  const name = parts[parts.length - 1];
  return name && name.length > 0 ? name : null;
}

/**
 * Returns the backup folder filename used for a transaction memory photo.
 */
export function getPhotoBackupFileName(fileName: string): string {
  return fileName.startsWith(BACKUP_PHOTO_PREFIX) ? fileName : `${BACKUP_PHOTO_PREFIX}${fileName}`;
}

/**
 * Maps an image filename extension to its MIME type for Android SAF creation.
 */
export function getMimeTypeForFilename(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  return 'image/jpeg';
}

export function getMemoriesDir(): string | null {
  const docDir: string | undefined =
    (FileSystemLegacy as any)?.documentDirectory ||
    (FileSystemNew as any)?.documentDirectory ||
    (FileSystemNew as any)?.Paths?.documentDirectory;
  if (!docDir) return null;
  return docDir.endsWith('/') ? `${docDir}memories/` : `${docDir}/memories/`;
}

/**
 * Checks whether a URI is already stored inside the app's permanent memories folder.
 */
export function isManagedMemoryUri(uri?: string | null): boolean {
  if (!uri) return false;
  const dir = getMemoriesDir();
  return !!dir && uri.startsWith(dir) && /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(uri.slice(dir.length));
}

/**
 * Opens the phone's gallery to select a single image.
 * Returns the picked URI or null if cancelled/denied.
 */
export async function pickMemoryPhotoFromGallery(): Promise<string | null> {
  try {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        'Permission Needed',
        'Please allow photo library access in your phone settings to attach a memory image.'
      );
      return null;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.7,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return null;
    }

    return result.assets[0].uri || null;
  } catch {
    Alert.alert('Photo Error', 'Could not open your photo gallery. Please try again.');
    return null;
  }
}

/**
 * Copies a picked gallery URI into persistent app storage so the OS cache cannot evict it.
 * If the URI is already managed in app storage, returns it unchanged.
 */
export async function saveMemoryPhoto(sourceUri: string): Promise<string> {
  if (isManagedMemoryUri(sourceUri)) {
    return sourceUri;
  }

  const dir = getMemoriesDir();
  if (!dir || !fsAny?.copyAsync || !fsAny?.makeDirectoryAsync) {
    return sourceUri;
  }

  await fsAny.makeDirectoryAsync(dir, { intermediates: true });

  const cleanUri = sourceUri.split('?')[0];
  const extMatch = cleanUri.match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext) ? ext : 'jpg';

  const filename = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
  const destUri = `${dir}${filename}`;

  await fsAny.copyAsync({ from: sourceUri, to: destUri });
  return destUri;
}

/**
 * Deletes a managed memory photo file if it exists inside the app's memories folder.
 */
export async function deleteMemoryPhoto(uri?: string | null): Promise<void> {
  if (!uri || !isManagedMemoryUri(uri)) return;
  try {
    if (fsAny?.deleteAsync) {
      await fsAny.deleteAsync(uri, { idempotent: true });
    }
  } catch {
    // Ignore cleanup errors if the file was already removed
  }
}

/**
 * Deletes all stored memory photos (used during full database reset).
 */
export async function clearAllMemoryPhotos(): Promise<void> {
  const dir = getMemoriesDir();
  if (!dir) return;
  try {
    if (fsAny?.deleteAsync) {
      await fsAny.deleteAsync(dir, { idempotent: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Copies any transaction memory photos not yet present in the backup folder.
 * Uses Android SAF when folderUri is a content:// URI and standard FS otherwise.
 * Never throws so a single photo error cannot break the JSON backup.
 */
export async function syncPhotosToBackupFolder(
  folderUri: string,
  photoUris: Array<string | null | undefined>
): Promise<{ copied: number; skipped: number; failed: number }> {
  const uniqueUris = Array.from(new Set(photoUris.filter((u): u is string => !!u)));
  if (!folderUri || uniqueUris.length === 0) {
    return { copied: 0, skipped: 0, failed: 0 };
  }

  let copied = 0;
  let skipped = 0;
  let failed = 0;

  const isSAF = folderUri.startsWith('content://') && StorageAccessFramework;
  const base64Encoding = getBase64Encoding();

  let safFiles: string[] = [];
  if (isSAF) {
    try {
      safFiles = (await StorageAccessFramework.readDirectoryAsync(folderUri)) || [];
    } catch {
      return { copied: 0, skipped: 0, failed: uniqueUris.length };
    }
  }

  const findSafPhotoUri = (backupFileName: string): string | undefined => {
    const baseName = backupFileName.replace(/\.[a-zA-Z0-9]+$/, '');
    const encoded = encodeURIComponent(backupFileName);
    const encodedBase = encodeURIComponent(baseName);
    return safFiles.find((u) => {
      if (!u) return false;
      let decoded = u;
      try {
        decoded = decodeURIComponent(u);
      } catch {
        // leave raw
      }
      return (
        u.endsWith(backupFileName) ||
        u.endsWith(encoded) ||
        u.includes(encodedBase) ||
        decoded.endsWith(backupFileName) ||
        decoded.includes(baseName)
      );
    });
  };

  for (const localUri of uniqueUris) {
    try {
      const fileName = getMemoryPhotoFilename(localUri);
      if (!fileName) {
        skipped++;
        continue;
      }

      const info = await fsAny?.getInfoAsync?.(localUri);
      if (!info?.exists) {
        failed++;
        continue;
      }

      const backupFileName = getPhotoBackupFileName(fileName);

      if (isSAF) {
        if (findSafPhotoUri(backupFileName)) {
          skipped++;
          continue;
        }
        const base64 = await fsAny.readAsStringAsync(localUri, { encoding: base64Encoding });
        if (!base64) {
          failed++;
          continue;
        }
        // Android SAF createFileAsync appends the extension from the MIME type
        const nameWithoutExt = backupFileName.replace(/\.[a-zA-Z0-9]+$/, '');
        const mimeType = getMimeTypeForFilename(fileName);
        const destUri = await StorageAccessFramework.createFileAsync(
          folderUri,
          nameWithoutExt,
          mimeType
        );
        if (!destUri || typeof destUri !== 'string') {
          failed++;
          continue;
        }
        await StorageAccessFramework.writeAsStringAsync(destUri, base64, {
          encoding: base64Encoding,
        });
        if(await StorageAccessFramework.readAsStringAsync(destUri,{encoding:base64Encoding})!==base64){
          failed++
          continue
        }
        safFiles.push(destUri);
        copied++;
      } else {
        const cleanDir = folderUri.endsWith('/') ? folderUri : `${folderUri}/`;
        const destPath = `${cleanDir}${backupFileName}`;
        const destInfo = await fsAny?.getInfoAsync?.(destPath);
        if (destInfo?.exists) {
          skipped++;
          continue;
        }
        await fsAny.copyAsync({ from: localUri, to: destPath });
        copied++;
      }
    } catch {
      failed++;
    }
  }

  return { copied, skipped, failed };
}

/**
 * Restores any missing transaction memory photos from the backup folder into
 * the app's local memories/ directory and returns updated local URIs keyed by
 * the original transaction photo_uri.
 */
export async function restorePhotosFromBackupFolder(
  folderUri: string,
  photoUris: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const restoredMap = new Map<string, string>();
  const uniqueUris = Array.from(new Set(photoUris.filter((u): u is string => !!u)));
  const memoriesDir = getMemoriesDir();
  if (!folderUri || !memoriesDir || uniqueUris.length === 0) {
    return restoredMap;
  }

  const isSAF = folderUri.startsWith('content://') && StorageAccessFramework;
  const base64Encoding = getBase64Encoding();

  let safFiles: string[] = [];
  if (isSAF) {
    try {
      safFiles = (await StorageAccessFramework.readDirectoryAsync(folderUri)) || [];
    } catch {
      return restoredMap;
    }
  }

  const findSafPhotoUri = (backupFileName: string): string | undefined => {
    const baseName = backupFileName.replace(/\.[a-zA-Z0-9]+$/, '');
    const encoded = encodeURIComponent(backupFileName);
    const encodedBase = encodeURIComponent(baseName);
    return safFiles.find((u) => {
      if (!u) return false;
      let decoded = u;
      try {
        decoded = decodeURIComponent(u);
      } catch {
        // leave raw
      }
      return (
        u.endsWith(backupFileName) ||
        u.endsWith(encoded) ||
        u.includes(encodedBase) ||
        decoded.endsWith(backupFileName) ||
        decoded.includes(baseName)
      );
    });
  };

  try {
    await fsAny.makeDirectoryAsync(memoriesDir, { intermediates: true });
  } catch {
    return restoredMap;
  }

  for (const originalUri of uniqueUris) {
    try {
      const fileName = getMemoryPhotoFilename(originalUri);
      if (!fileName) continue;

      // If original local file already exists, keep it
      const existingInfo = await fsAny?.getInfoAsync?.(originalUri);
      if (existingInfo?.exists) continue;

      // If same filename already exists inside memories/, reuse it
      const targetLocalUri = `${memoriesDir}${fileName}`;
      const localTargetInfo = await fsAny?.getInfoAsync?.(targetLocalUri);
      if (localTargetInfo?.exists) {
        restoredMap.set(originalUri, targetLocalUri);
        continue;
      }

      const backupFileName = getPhotoBackupFileName(fileName);

      if (isSAF) {
        const srcUri = findSafPhotoUri(backupFileName);
        if (!srcUri) continue;
        const base64 = await StorageAccessFramework.readAsStringAsync(srcUri, {
          encoding: base64Encoding,
        });
        if (!base64) continue;
        await fsAny.writeAsStringAsync(targetLocalUri, base64, {
          encoding: base64Encoding,
        });
        restoredMap.set(originalUri, targetLocalUri);
      } else {
        const cleanDir = folderUri.endsWith('/') ? folderUri : `${folderUri}/`;
        const srcPath = `${cleanDir}${backupFileName}`;
        const srcInfo = await fsAny?.getInfoAsync?.(srcPath);
        if (!srcInfo?.exists) continue;
        await fsAny.copyAsync({ from: srcPath, to: targetLocalUri });
        restoredMap.set(originalUri, targetLocalUri);
      }
    } catch {
      // Skip any photo that could not be restored
    }
  }

  return restoredMap;
}

/** Only remove files after their undo receipt has expired and no live row needs them. */
export async function cleanRetiredPhotos(){
  const db=await getDatabase()
  const rows=await db.getAllAsync<{uri:string}>('SELECT uri FROM retired_photos')
  for(const {uri} of rows){
    const used=await db.getFirstAsync(`SELECT 1 FROM transactions WHERE photo_uri=? UNION ALL
      SELECT 1 FROM panda_actions WHERE state='committed' AND json_extract(payload,'$.before[0].photo_uri')=? LIMIT 1`,uri,uri)
    if(!used&&isManagedMemoryUri(uri))await fsAny.deleteAsync(uri,{idempotent:true})
    await db.runAsync('DELETE FROM retired_photos WHERE uri=?',uri)
  }
}
