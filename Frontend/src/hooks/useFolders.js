import { useState, useEffect, useCallback, useRef } from 'react';
import { API_BASE } from '../config/api';

export const FOLDER_NAME_MAX_LENGTH = 100;
export const FOLDERS_UPDATED_EVENT = 'upskillr_folders_updated';

/**
 * Shared folder name validation matching backend constraints:
 * trims whitespace, checks non-empty, max length (100), and duplicate names.
 */
export const validateFolderName = (rawName, existingFolders = [], editingFolderId = null) => {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) {
    return { valid: false, trimmed: '', error: 'Folder name is required.' };
  }
  if (trimmed.length > FOLDER_NAME_MAX_LENGTH) {
    return {
      valid: false,
      trimmed,
      error: `Folder name must be ${FOLDER_NAME_MAX_LENGTH} characters or less.`
    };
  }
  const duplicate = (existingFolders || []).find(
    (f) =>
      String(f._id) !== String(editingFolderId || '') &&
      String(f.name || '').trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (duplicate) {
    return {
      valid: false,
      trimmed,
      error: editingFolderId
        ? 'Another folder with this name already exists.'
        : 'A folder with this name already exists.'
    };
  }
  return { valid: true, trimmed, error: '' };
};

const getAuthHeaders = (includeJson = false) => {
  const token = sessionStorage.getItem('upskillr_token');
  const headers = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return { token, headers };
};

/**
 * Shared hook for managing learner Bookmark/Note folders across
 * Course Workspace, Bookmarks, and Notes views with cross-view synchronization.
 */
export const useFolders = () => {
  const [folders, setFolders] = useState([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const submitLockRef = useRef(false);

  const refreshFolders = useCallback(async () => {
    const { token, headers } = getAuthHeaders(false);
    if (!token) {
      setFolders([]);
      return [];
    }
    setLoadingFolders(true);
    try {
      const res = await fetch(`${API_BASE}/learners/me/folders`, {
        headers,
        credentials: 'include'
      });
      const json = await res.json();
      if (json.success && Array.isArray(json.folders)) {
        setFolders(json.folders);
        return json.folders;
      }
      return [];
    } catch {
      return [];
    } finally {
      setLoadingFolders(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const { token, headers } = getAuthHeaders(false);
    if (token) {
      fetch(`${API_BASE}/learners/me/folders`, {
        headers,
        credentials: 'include'
      })
        .then((res) => res.json())
        .then((json) => {
          if (active && json.success && Array.isArray(json.folders)) {
            setFolders(json.folders);
          }
        })
        .catch(() => {});
    }

    const handleSync = () => {
      refreshFolders();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshFolders();
      }
    };
    window.addEventListener(FOLDERS_UPDATED_EVENT, handleSync);
    window.addEventListener('focus', handleSync);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.removeEventListener(FOLDERS_UPDATED_EVENT, handleSync);
      window.removeEventListener('focus', handleSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshFolders]);

  const notifyFoldersChanged = () => {
    window.dispatchEvent(new CustomEvent(FOLDERS_UPDATED_EVENT));
  };

  const createFolder = useCallback(async ({ name, description = '', color = '#10b981' }) => {
    if (submitLockRef.current) {
      return { success: false, error: 'Folder creation already in progress.' };
    }

    const check = validateFolderName(name, folders);
    if (!check.valid) {
      return { success: false, error: check.error };
    }

    const { token, headers } = getAuthHeaders(true);
    if (!token) {
      return { success: false, error: 'Please log in to create folders.' };
    }

    submitLockRef.current = true;
    setCreatingFolder(true);
    try {
      const res = await fetch(`${API_BASE}/learners/me/folders`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          name: check.trimmed,
          description: String(description || '').trim(),
          color: color || '#10b981'
        })
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok || !resData.success || !resData.folder) {
        return {
          success: false,
          error: resData.message || 'Failed to create folder.'
        };
      }
      setFolders((prev) => [
        resData.folder,
        ...prev.filter((f) => String(f._id) !== String(resData.folder._id))
      ]);
      notifyFoldersChanged();
      return { success: true, folder: resData.folder };
    } catch {
      return { success: false, error: 'Unable to create folder. Please try again.' };
    } finally {
      submitLockRef.current = false;
      setCreatingFolder(false);
    }
  }, [folders]);

  const updateFolder = useCallback(async (folderId, { name, description = '', color = '#10b981' }) => {
    if (submitLockRef.current) {
      return { success: false, error: 'Update already in progress.' };
    }

    const check = validateFolderName(name, folders, folderId);
    if (!check.valid) {
      return { success: false, error: check.error };
    }

    const { token, headers } = getAuthHeaders(true);
    if (!token) {
      return { success: false, error: 'Please log in to update folders.' };
    }

    submitLockRef.current = true;
    setCreatingFolder(true);
    try {
      const res = await fetch(`${API_BASE}/learners/me/folders/${folderId}`, {
        method: 'PATCH',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          name: check.trimmed,
          description: String(description || '').trim(),
          color: color || '#10b981'
        })
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok || !resData.success || !resData.folder) {
        return {
          success: false,
          error: resData.message || 'Failed to update folder.'
        };
      }
      setFolders((prev) =>
        prev.map((f) => (String(f._id) === String(folderId) ? resData.folder : f))
      );
      notifyFoldersChanged();
      return { success: true, folder: resData.folder };
    } catch {
      return { success: false, error: 'Error saving folder.' };
    } finally {
      submitLockRef.current = false;
      setCreatingFolder(false);
    }
  }, [folders]);

  const deleteFolder = useCallback(async (folderId) => {
    if (!folderId) {
      return { success: false, error: 'Invalid folder ID.' };
    }
    const { token, headers } = getAuthHeaders(false);
    if (!token) {
      return { success: false, error: 'Please log in to delete folders.' };
    }
    setFolders((prev) => prev.filter((f) => String(f._id) !== String(folderId)));
    try {
      const res = await fetch(`${API_BASE}/learners/me/folders/${folderId}`, {
        method: 'DELETE',
        headers,
        credentials: 'include'
      });
      const resData = await res.json().catch(() => ({}));
      if (!res.ok || !resData.success) {
        await refreshFolders();
        return { success: false, error: resData.message || 'Failed to delete folder.' };
      }
      notifyFoldersChanged();
      return { success: true };
    } catch {
      await refreshFolders();
      return { success: false, error: 'Unable to delete folder. Please try again.' };
    }
  }, [refreshFolders]);

  return {
    folders,
    setFolders,
    loadingFolders,
    creatingFolder,
    refreshFolders,
    createFolder,
    updateFolder,
    deleteFolder
  };
};

export default useFolders;
