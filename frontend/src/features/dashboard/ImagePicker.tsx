import { useEffect, useId, useState, type DragEvent } from "react";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Returns an Arabic error message, or null when the file is an acceptable image. */
export function validateImage(file: File) {
  if (!IMAGE_TYPES.includes(file.type)) return "الصيغ المدعومة: JPG أو PNG أو WEBP";
  if (file.size > MAX_IMAGE_BYTES) return "حجم الصورة يجب ألا يتجاوز 5 ميجابايت";
  return null;
}

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} م.ب` : `${Math.max(1, Math.round(bytes / 1024))} ك.ب`;

type Props = {
  value: File | null;
  onChange: (file: File | null) => void;
  onError?: (message: string) => void;
  label?: string;
  required?: boolean;
  disabled?: boolean;
};

export default function ImagePicker({ value, onChange, onError, label = "صورة المنشأة", required, disabled }: Props) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  // Object URLs must be revoked, otherwise every picked image stays in memory.
  useEffect(() => {
    if (!value) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const pick = (file: File | undefined) => {
    if (!file) return;
    const problem = validateImage(file);
    if (problem) {
      onError?.(problem);
      return;
    }
    onChange(file);
  };

  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) pick(event.dataTransfer.files?.[0]);
  };

  return (
    <div className="image-picker">
      <span className="image-picker-label">
        {label}
        {required && <b aria-hidden="true"> *</b>}
      </span>
      <label
        htmlFor={inputId}
        className={`image-picker-zone${dragging ? " is-dragging" : ""}${preview ? " has-image" : ""}${disabled ? " is-disabled" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {preview ? (
          <>
            <img src={preview} alt="معاينة الصورة المختارة" />
            <span className="image-picker-overlay">تغيير الصورة</span>
          </>
        ) : (
          <span className="image-picker-empty">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <circle cx="9" cy="10" r="2" />
              <path d="m21 16-5-5-9 9" />
            </svg>
            <strong>اسحب الصورة هنا أو اضغط للاختيار</strong>
            <small>JPG أو PNG أو WEBP · حتى 5 ميجابايت</small>
          </span>
        )}
        <input
          id={inputId}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          disabled={disabled}
          onChange={(event) => {
            pick(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </label>
      {value && (
        <div className="image-picker-meta">
          <span title={value.name}>{value.name}</span>
          <small>{formatSize(value.size)}</small>
          <button type="button" className="image-picker-remove" onClick={() => onChange(null)} disabled={disabled}>
            إزالة
          </button>
        </div>
      )}
    </div>
  );
}
