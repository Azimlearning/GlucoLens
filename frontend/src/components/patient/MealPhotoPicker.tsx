import { useRef, useState, type DragEvent } from "react"
import clsx from "clsx"
import { Camera, ImagePlus } from "lucide-react"
import { Button } from "@/components/shared/Button"
import { PHOTO_ACCEPT } from "./mealMath"

export interface MealPhotoPickerProps {
  onFile: (file: File) => void
  disabled?: boolean
}

/**
 * Two big buttons (take a photo / choose one) plus a drag-and-drop zone on desktop.
 * "Take photo" opens the rear camera on phones; on desktop both open the file picker.
 */
export function MealPhotoPicker({ onFile, disabled }: MealPhotoPickerProps) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const take = (files: FileList | null) => {
    const f = files?.[0]
    if (f) onFile(f)
  }

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    if (!disabled) take(e.dataTransfer.files)
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={clsx(
        "rounded-lg border-2 border-dashed px-5 py-8 text-center transition-colors duration-fast sm:px-8 sm:py-10",
        dragging ? "border-brand-500 bg-brand-50" : "border-gl-stone-200 bg-gl-bg-sunk/60",
      )}
    >
      <div aria-hidden="true" className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gl-ink text-brand-300 shadow-gl-ink">
        <Camera className="h-7 w-7" />
      </div>
      <p className="mt-4 font-display text-h4 font-semibold text-gl-ink">Snap your plate</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-gl-stone-500">
        Take the photo from above with the whole plate in view. Good light helps.
      </p>
      <div className="mx-auto mt-6 flex max-w-md flex-col gap-3 sm:flex-row">
        <Button size="lg" fullWidth leftIcon={<Camera />} onClick={() => cameraRef.current?.click()} disabled={disabled}>
          Take photo
        </Button>
        <Button size="lg" variant="secondary" fullWidth leftIcon={<ImagePlus />} onClick={() => galleryRef.current?.click()} disabled={disabled}>
          Choose photo
        </Button>
      </div>
      <p className="mt-4 hidden text-xs text-gl-stone-500 sm:block">or drag a photo here · JPG, PNG, WebP or HEIC</p>
      <p className="mt-4 text-xs text-gl-stone-500 sm:hidden">JPG, PNG, WebP or HEIC</p>

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          take(e.target.files)
          e.target.value = ""
        }}
      />
      <input
        ref={galleryRef}
        type="file"
        accept={PHOTO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a meal photo"
        onChange={(e) => {
          take(e.target.files)
          e.target.value = ""
        }}
      />
    </div>
  )
}
