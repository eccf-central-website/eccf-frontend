'use client'

/**
 * ProfilePhotoDialog — shared "Change profile picture" dialog.
 *
 * Used by the account menu (UserMenu) and the personal Settings page.
 * Compresses the chosen image in the browser, saves it through the
 * updateDashboardProfilePhotoAction server action, and reports the saved URL
 * back to the caller so avatars can update without a reload.
 */

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, UploadCloud, UserRound, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/dashboard/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/dashboard/ui/dialog'
import { compressImage } from '@/lib/image-compression'
import { updateDashboardProfilePhotoAction } from '@/app/actions/worker-actions'

interface ProfilePhotoDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  name?: string
  team?: string
  currentPhotoUrl?: string
  onSaved?: (profileImageUrl: string) => void
}

export default function ProfilePhotoDialog({
  open,
  onOpenChange,
  name,
  team,
  currentPhotoUrl,
  onSaved,
}: ProfilePhotoDialogProps) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [imgError, setImgError] = useState(false)

  const displayName = name || 'Worker'
  const initials = name
    ? name
        .trim()
        .split(/\s+/)
        .map((part) => part[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : null

  // Clean up object URLs when the preview changes or the dialog unmounts.
  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  const handleFileSelect = (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose a valid image file (JPG, PNG, or WebP).')
      return
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error('Image is too large. Please select a photo under 10MB.')
      return
    }

    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl)
    }

    setSelectedFile(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) handleFileSelect(file)
  }

  const handleDrop = (event: React.DragEvent<HTMLButtonElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) handleFileSelect(file)
  }

  const resetSelection = () => {
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl)
    }
    setSelectedFile(null)
    setPreviewUrl(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleOpenChange = (next: boolean) => {
    if (!next && isUploading) return
    if (!next) resetSelection()
    onOpenChange(next)
  }

  const handleSave = async () => {
    if (!selectedFile) return

    setIsUploading(true)
    const toastId = toast.loading('Compressing and updating profile photo...')

    try {
      // Compress client-side so the payload stays crisp but small.
      const compressed = await compressImage(
        selectedFile,
        { maxWidth: 1000, maxHeight: 1000, quality: 0.85 },
        { fullName: name, team }
      )

      const result = await updateDashboardProfilePhotoAction({
        base64Image: compressed.base64,
      })

      if (result.ok) {
        if (result.data?.profileImageUrl) {
          onSaved?.(result.data.profileImageUrl)
        }
        toast.success('Profile picture updated successfully!', { id: toastId })
        resetSelection()
        onOpenChange(false)
        router.refresh()
      } else {
        toast.error(result.error || 'Failed to update profile picture.', { id: toastId })
      }
    } catch (err) {
      console.error('[ProfilePhotoDialog] Error saving profile photo:', err)
      toast.error('An unexpected error occurred while uploading your photo.', { id: toastId })
    } finally {
      setIsUploading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Update Profile Picture</DialogTitle>
          <DialogDescription>
            Upload a clear portrait or headshot. This photo is displayed on your dashboard and
            official fellowship records.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Avatar Preview Area */}
          <div className="flex flex-col items-center justify-center gap-3">
            <div className="relative h-28 w-28 overflow-hidden rounded-full bg-muted ring-2 ring-primary/25">
              {previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewUrl} alt="New preview" className="h-full w-full object-cover" />
              ) : currentPhotoUrl && !imgError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={currentPhotoUrl}
                  alt={displayName}
                  className="h-full w-full object-cover"
                  onError={() => setImgError(true)}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-primary/10 text-2xl font-semibold text-primary">
                  {initials || <UserRound className="h-10 w-10 text-primary/70" aria-hidden="true" />}
                </div>
              )}

              {selectedFile && !isUploading && (
                <button
                  type="button"
                  onClick={resetSelection}
                  className="absolute right-0.5 top-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow transition-colors hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title="Remove selected photo"
                  aria-label="Remove selected photo"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {selectedFile && (
              <div className="text-center">
                <p className="max-w-[240px] truncate text-[13px] font-medium text-foreground">
                  {selectedFile.name}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {(selectedFile.size / 1024).toFixed(0)} KB • Ready to save
                </p>
              </div>
            )}
          </div>

          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            aria-label="Choose profile picture file"
            onChange={handleInputChange}
          />

          {/* Upload / Dropzone Box */}
          <button
            type="button"
            onDragOver={(event) => {
              event.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              isDragging
                ? 'border-primary bg-primary/5'
                : 'border-muted-foreground/25 hover:border-primary/50 hover:bg-accent/40'
            }`}
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                {selectedFile ? 'Choose a different photo' : 'Click to select or drag and drop'}
              </p>
              <p className="text-[13px] text-muted-foreground">
                JPG, PNG, or WebP up to 10MB (automatically compressed)
              </p>
            </div>
          </button>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isUploading}
            className="min-h-11 sm:min-h-10"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={!selectedFile || isUploading}
            className="min-h-11 gap-2 sm:min-h-10"
          >
            {isUploading ? (
              <>
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                Saving...
              </>
            ) : (
              'Save Photo'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
