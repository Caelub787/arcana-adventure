import { useState, useEffect, useCallback, useRef } from 'react';
import { LoadingLogo } from "@/components/LoadingLogo";
import { createPortal } from 'react-dom';
import { FloatingPanel } from '@/components/ui/floating-panel';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { Folder, FolderOpen, ArrowLeft, Search, Image, Check, Home, AlertCircle, RefreshCw, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/hooks/use-toast';

interface DriveFolder {
  id: string;
  name: string;
}

interface DriveImage {
  id: string;
  name: string;
  thumbnailLink?: string;
  webContentLink?: string;
}

interface ImageBrowserProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (imageData: string) => void;
  title?: string;
  saveToFile?: boolean;
  /** Show as a floating panel instead of a modal overlay (default: modal, unchanged). */
  floating?: boolean;
}

export function ImageBrowser({ open, onOpenChange, onSelect, title = "Browse Image Library", saveToFile = false, floating = true }: ImageBrowserProps) {
  const queryClient = useQueryClient();
  const [currentFolderId, setCurrentFolderId] = useState<string | undefined>(undefined);
  const [folderStack, setFolderStack] = useState<{ id: string | undefined; name: string }[]>([
    { id: undefined, name: 'Image Library' }
  ]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await queryClient.invalidateQueries({ queryKey: ['drive-folders'] });
      await queryClient.invalidateQueries({ queryKey: ['drive-images'] });
      await queryClient.invalidateQueries({ queryKey: ['drive-search'] });
      // The item smith keeps a note of what each picture shows so it can
      // find one by what it is OF. Refreshing is the ONLY thing that starts
      // that look (the owner asked for it that way), and it only looks at
      // files it has never looked at, only for the account the smith
      // belongs to. Not awaited, so Refresh never feels slow. Everybody
      // else gets nothing back; the owner is told if it couldn't start.
      void fetch('/api/ca/item-smith/images/catch-up', { method: 'POST', credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.why) toast({ title: "Pictures weren't looked at", description: d.why });
        })
        .catch(() => {});
      toast({ title: 'Refreshed', description: 'Image library updated with latest files' });
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to refresh library', variant: 'destructive' });
    } finally {
      setIsRefreshing(false);
    }
  };

  // Which Drive folder all of this is coming from. Named in the breadcrumb
  // because two folders can share a name, and then nothing on screen tells
  // you which of them you're looking at.
  const { data: library } = useQuery<{ id: string | null; name: string | null }>({
    queryKey: ['drive-library'],
    queryFn: async () => {
      const res = await fetch('/api/drive/library', { credentials: 'include' });
      if (!res.ok) return { id: null, name: null };
      return res.json();
    },
    staleTime: 60 * 60 * 1000,
  });
  const libraryName = library?.name || null;

  const { data: folders = [], isLoading: foldersLoading } = useQuery({
    queryKey: ['drive-folders', currentFolderId],
    queryFn: async () => {
      const url = currentFolderId 
        ? `/api/drive/folders?parentId=${encodeURIComponent(currentFolderId)}`
        : '/api/drive/folders';
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load folders');
      return res.json() as Promise<DriveFolder[]>;
    },
    enabled: open && !searchQuery,
  });

  const { data: images = [], isLoading: imagesLoading } = useQuery({
    queryKey: ['drive-images', currentFolderId],
    queryFn: async () => {
      const url = currentFolderId 
        ? `/api/drive/images?folderId=${encodeURIComponent(currentFolderId)}`
        : '/api/drive/images';
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to load images');
      return res.json() as Promise<DriveImage[]>;
    },
    enabled: open && !searchQuery,
  });

  useEffect(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    if (searchQuery.length < 2) {
      setDebouncedSearch('');
      return;
    }
    debounceTimerRef.current = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 400);
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [searchQuery]);

  const { data: searchResults = [], isLoading: searchLoading } = useQuery({
    queryKey: ['drive-search', debouncedSearch, currentFolderId],
    queryFn: async () => {
      const params = new URLSearchParams({ q: debouncedSearch });
      if (currentFolderId) params.set('folderId', currentFolderId);
      const res = await fetch(`/api/drive/search?${params}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to search images');
      return res.json() as Promise<DriveImage[]>;
    },
    enabled: open && debouncedSearch.length >= 2,
  });

  const navigateToFolder = (folder: DriveFolder) => {
    setFolderStack(prev => [...prev, { id: folder.id, name: folder.name }]);
    setCurrentFolderId(folder.id);
    setSelectedImageId(null);
  };

  const navigateBack = () => {
    if (folderStack.length > 1) {
      const newStack = [...folderStack];
      newStack.pop();
      setFolderStack(newStack);
      setCurrentFolderId(newStack[newStack.length - 1].id);
      setSelectedImageId(null);
    }
  };

  const navigateToRoot = () => {
    setFolderStack([{ id: undefined, name: 'Image Library' }]);
    setCurrentFolderId(undefined);
    setSelectedImageId(null);
  };

  const handleSelectImage = async (image: DriveImage) => {
    setSelectedImageId(image.id);
    setIsLoadingImage(true);
    
    try {
      if (saveToFile) {
        const res = await fetch(`/api/drive/image/${image.id}/save`, { method: 'POST', credentials: 'include' });
        if (!res.ok) throw new Error('Failed to save image');
        const { url } = await res.json();
        onSelect(url);
      } else {
        const res = await fetch(`/api/drive/image/${image.id}`, { credentials: 'include' });
        if (!res.ok) throw new Error('Failed to load image');
        const { data } = await res.json();
        onSelect(data);
      }
      onOpenChange(false);
    } catch (error) {
      console.error('Failed to load image:', error);
      toast({
        title: 'Could not load image',
        description: 'This image could not be loaded from the library. Try another image or refresh the library.',
        variant: 'destructive',
      });
    } finally {
      setIsLoadingImage(false);
      setSelectedImageId(null);
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (target?.closest?.('[data-image-browser-content]')) {
        e.stopImmediatePropagation();
      }
    };
    document.addEventListener('focusin', handleFocusIn, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setDebouncedSearch('');
      setSelectedImageId(null);
    }
  }, [open]);

  const isSearching = debouncedSearch.length >= 2;
  const displayedImages = isSearching ? searchResults : images;
  const isLoading = foldersLoading || imagesLoading || (searchQuery.length >= 2 && (searchLoading || searchQuery !== debouncedSearch));

  if (!open) return null;

  const body = (
    <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 gap-2 sm:gap-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-500" />
          <Input
            ref={searchInputRef}
            placeholder="Search images..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            className="pl-10 bg-stone-900 border-stone-700 text-stone-200"
            data-testid="input-image-search"
          />
        </div>
        <Button
          variant="outline"
          size="icon"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="border-stone-700 hover:bg-stone-800 hover:text-amber-500"
          title="Refresh library"
          data-testid="button-refresh-library"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      {!isSearching && (
        <div className="flex items-center gap-1 text-sm overflow-x-auto shrink-0">
          <Button
            variant="ghost"
            size="sm"
            className="text-stone-400 hover:text-amber-500 p-1 h-auto"
            onClick={navigateToRoot}
            data-testid="button-nav-root"
            title={libraryName ? `The library reads one Drive folder: ${libraryName}` : undefined}
          >
            <Home className="h-4 w-4" />
            {libraryName && (
              <span className="ml-1 hidden sm:inline" data-testid="image-browser-library-name">
                {libraryName}
              </span>
            )}
          </Button>
          {folderStack.slice(1).map((folder, index) => (
            <div key={folder.id || 'root'} className="flex items-center">
              <span className="text-stone-600 mx-1">/</span>
              <Button
                variant="ghost"
                size="sm"
                className="text-stone-400 hover:text-amber-500 p-1 h-auto truncate max-w-[100px]"
                onClick={() => {
                  const targetIndex = index + 1;
                  setFolderStack(folderStack.slice(0, targetIndex + 1));
                  setCurrentFolderId(folder.id);
                }}
                data-testid={`button-nav-folder-${folder.id}`}
              >
                {folder.name}
              </Button>
            </div>
          ))}
        </div>
      )}

      {!isSearching && folderStack.length > 1 && (
        <Button
          variant="outline"
          size="sm"
          onClick={navigateBack}
          className="w-fit text-stone-400 border-stone-700 hover:bg-stone-800 shrink-0"
          data-testid="button-nav-back"
        >
          <ArrowLeft className="h-4 w-4 mr-1" />
          Back
        </Button>
      )}

      <div
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
        style={{ WebkitOverflowScrolling: 'touch' }}
        onTouchMove={(e) => e.stopPropagation()}
      >
        {isLoading ? (
          <div className="flex items-center justify-center h-[200px] sm:h-[300px]">
            <LoadingLogo className="h-8 w-8 text-amber-500" />
          </div>
        ) : (
          <div className="space-y-4 pr-2 sm:pr-4">
            {!isSearching && folders.length > 0 && (
              <div>
                <h3 className="text-xs text-stone-500 uppercase tracking-wider mb-2">Folders</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {folders.map((folder) => (
                    <button
                      key={folder.id}
                      onClick={() => navigateToFolder(folder)}
                      className="flex items-center gap-2 p-2 sm:p-3 bg-stone-900 border border-stone-800 rounded-lg hover:border-amber-600/50 transition-colors text-left"
                      data-testid={`button-folder-${folder.id}`}
                    >
                      <Folder className="h-4 w-4 sm:h-5 sm:w-5 text-amber-600 flex-shrink-0" />
                      <span className="text-xs sm:text-sm text-stone-300 truncate">{folder.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {displayedImages.length > 0 && (
              <div>
                <h3 className="text-xs text-stone-500 uppercase tracking-wider mb-2">
                  {isSearching ? 'Search Results' : 'Images'}
                </h3>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 pb-2">
                  {displayedImages.map((image) => (
                    <button
                      key={image.id}
                      onClick={() => handleSelectImage(image)}
                      disabled={isLoadingImage}
                      className={`relative aspect-square bg-stone-900 border rounded-lg overflow-hidden transition-all ${
                        selectedImageId === image.id 
                          ? 'border-amber-500 ring-2 ring-amber-500/50' 
                          : 'border-stone-800 hover:border-amber-600/50'
                      }`}
                      data-testid={`button-image-${image.id}`}
                    >
                      {image.thumbnailLink ? (
                        <img
                          src={image.thumbnailLink}
                          alt={image.name}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Image className="h-8 w-8 text-stone-700" />
                        </div>
                      )}
                      
                      {selectedImageId === image.id && isLoadingImage && (
                        <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                          <LoadingLogo className="h-6 w-6 text-amber-500" />
                        </div>
                      )}
                      
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-1">
                        <span className="text-[10px] text-stone-300 truncate block">{image.name}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!isLoading && folders.length === 0 && displayedImages.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-3 py-8 text-stone-500">
                <Image className="h-12 w-12" />
                <p>
                  {isSearching
                    ? 'No images found for your search'
                    : 'No images or folders in this location'}
                </p>
                {!isSearching && <FolderCheck />}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex justify-end pt-2 sm:pt-3 border-t border-stone-800 shrink-0">
        <Button
          variant="outline"
          onClick={() => onOpenChange(false)}
          className="text-stone-400 border-stone-700 hover:bg-stone-800"
          data-testid="button-cancel-image-browser"
        >
          Cancel
        </Button>
      </div>
    </div>
  );

  // A floating panel, like every other window in the app: draggable,
  // resizable, and it does not black out what is behind it. That matters
  // most here, picking a scene's background while you cannot see the scene
  // is picking it blind. The modal below is what this used to be, kept for
  // anywhere that genuinely needs to block.
  if (floating) {
    return (
      <FloatingPanel open onClose={() => onOpenChange(false)} title={<span className="text-amber-500">{title}</span>} panelKey="image-browser-floating"
        defaultSize={{ width: Math.min(600, window.innerWidth - 32), height: Math.min(640, window.innerHeight - 100) }}
        defaultPosition={{ x: Math.max(16, Math.round((window.innerWidth - Math.min(600, window.innerWidth - 32)) / 2)), y: 70 }} minWidth={320} minHeight={300}>
        <div className="h-full flex flex-col bg-stone-950 text-stone-200" data-image-browser-content="true">{body}</div>
      </FloatingPanel>
    );
  }

  return createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50"
        style={{ zIndex: 10900, pointerEvents: 'auto' }}
        onClick={() => onOpenChange(false)}
        data-image-browser-overlay="true"
      />
      <div
        className="fixed inset-0 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-[600px] sm:h-[70vh] sm:rounded-lg bg-stone-950 border border-stone-800 text-stone-200 shadow-2xl flex flex-col overflow-hidden"
        style={{ zIndex: 10901, pointerEvents: 'auto', touchAction: 'auto' }}
        data-image-browser-content="true"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onFocusCapture={(e) => e.stopPropagation()}
        onBlurCapture={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-2 border-b border-stone-800 bg-stone-900 select-none shrink-0">
          <div>
            <h2 className="text-amber-500 font-display text-lg">{title}</h2>
            <p className="text-stone-400 text-xs">Browse your Google Drive image library</p>
          </div>
          <button
            onClick={() => onOpenChange(false)}
            className="text-stone-400 hover:text-stone-200 p-1"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {body}
      </div>
    </>,
    document.body
  );
}

/**
 * "I added a folder and it isn't here."
 *
 * Four quite different causes look the same from this side, the link is
 * wrong, the folder isn't shared, it isn't inside the library folder at all,
 * or the account that reads the library can't see what's in it, and the
 * only way to tell them apart is to ask Google. So: paste the link, get the
 * answer, rather than it being a thing somebody has to ask a person about.
 */
function FolderCheck() {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<
    { ok: boolean; verdict: string; twin?: { id: string; name: string } | null } | null
  >(null);

  const ask = async () => {
    if (!link.trim() || busy) return;
    setBusy(true);
    setOut(null);
    try {
      const res = await fetch(`/api/drive/check-folder?folder=${encodeURIComponent(link.trim())}`, { credentials: 'include' });
      setOut(await res.json());
    } catch {
      setOut({ ok: false, verdict: "Couldn't ask just now, try again in a moment." });
    } finally { setBusy(false); }
  };

  if (!open) {
    return (
      <button
        type="button" onClick={() => setOpen(true)}
        className="text-[11px] text-stone-500 underline decoration-dotted hover:text-stone-300"
        data-testid="image-browser-why"
      >
        Added a folder in Drive and can't see it?
      </button>
    );
  }
  return (
    <div className="w-full max-w-md space-y-1.5 px-3">
      <div className="flex gap-1.5">
        <input
          value={link} onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void ask(); }}
          placeholder="Paste the folder's Drive link"
          className="h-8 flex-1 min-w-0 rounded border border-stone-700 bg-stone-950 px-2 text-xs text-stone-100"
          data-testid="image-browser-check-input"
        />
        <button
          type="button" onClick={ask} disabled={busy || !link.trim()}
          className="h-8 shrink-0 rounded bg-amber-700 px-2.5 text-xs text-white hover:bg-amber-600 disabled:opacity-40"
          data-testid="image-browser-check-go"
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
      </div>
      {out && (
        <div
          className={`rounded border px-2 py-1.5 text-left text-[11px] ${out.ok ? 'border-emerald-800/60 bg-emerald-950/25 text-emerald-200' : 'border-amber-700/50 bg-amber-950/25 text-amber-200'}`}
          data-testid="image-browser-check-verdict"
        >
          {out.verdict}
          {out.twin && (
            <a
              href={`https://drive.google.com/drive/folders/${out.twin.id}`}
              target="_blank" rel="noreferrer"
              className="mt-1 block underline hover:text-amber-100"
              data-testid="image-browser-check-twin"
            >
              Open the one that's in the library →
            </a>
          )}
        </div>
      )}
    </div>
  );
}
