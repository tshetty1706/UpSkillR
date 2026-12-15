# UpSkillR Cloudinary Integration Architecture

## 1. Overview
UpSkillR uses **Cloudinary** as the single cloud storage provider for all user-uploaded **images** (profile photos, course thumbnails, lesson images) and **PDF/document resources** (course resources, lesson PDFs, instructor application resumes and certificates).

Every upload follows the pipeline:
```text
File Upload (Frontend FormData)
  → Backend Validation (Multer memoryStorage + MIME/size checks)
  → Cloudinary Upload (uploadBufferToCloudinary)
  → Cloudinary Secure URL (secure_url + public_id)
  → MongoDB Storage (existing schema fields)
  → API Retrieval
  → Frontend Display / PDF Viewer
```

## 2. Supported File Types
- **Images**: PNG, JPG/JPEG, WebP, GIF, SVG (`resource_type: "auto"` → stored as `image`).
- **PDFs & Documents**: PDF, DOC, DOCX (`resource_type: "raw"` → stored as `raw` so Cloudinary does not attempt image parsing on PDFs).
- **Videos**: MP4, WebM, etc. (Mux primary, Cloudinary `resource_type: "video"` fallback).

## 3. Environment Variables
Configured in `Backend/.env` (never committed or exposed to the frontend):
- `CLOUDINARY_URL` (`cloudinary://<api_key>:<api_secret>@<cloud_name>`)
- Or individual variables: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

## 4. Backend Upload & Deletion Flow
- **Central Service**: `Backend/controller/mediaController.js`
  - `getCloudinaryConfig()`: Parses `CLOUDINARY_URL` or individual env vars.
  - `uploadBufferToCloudinary(fileBuffer, mimetype, originalname, folder)`: Uploads in-memory `req.file.buffer` directly to Cloudinary via signed multipart POST. Throws an error if credentials are missing or upload fails (no base64 or local-disk fallback).
  - `deleteCloudinaryAsset(imageUrlOrPublicId, resourceType)`: Extracts `public_id` via `extractCloudinaryPublicId()` and calls Cloudinary `destroy` API.
- **Document Proxy**: `Backend/utils/documentProxyHelper.js`
  - Streams remote Cloudinary PDFs/documents with automatic signed download fallback if a Cloudinary asset returns a 401 ACL error.

## 5. Upload Sources & Database Fields
| Upload Source | Controller | Multer Route | MongoDB Model & Fields |
| --- | --- | --- | --- |
| Learner / Instructor Profile Photo | `authController.js` (`uploadProfilePhoto`) | `authRoutes.js` | `Learner` / `Instructor`: `avatar`, `avatarPublicId` |
| Instructor Application Photo | `instructorApplicationController.js` (`uploadPhoto`) | `instructorApplicationRoutes.js` | `Instructor` & `InstructorApplication`: `avatar`, `avatarPublicId` |
| Course Thumbnail | `courseController.js` (`updateThumbnail`) | `courseRoutes.js` | `Course`: `thumbnail`, `thumbnail_public_id` |
| Course Resource / PDF | `courseController.js` (`uploadResource`) | `courseRoutes.js` | `Course.lessons[].resources[]`: `fileUrl` |
| Lesson Material / PDF / Image | `courseContentController.js` (`uploadResourceFromDevice`) | `courseRoutes.js` | `Course.notes[]` / `items[]`: `fileUrl`, `mediaUrl`, `cloudinaryUrl`, `cloudinaryPublicId` |

## 6. File Replacement & Deletion
When replacing a profile photo or course thumbnail:
1. The new file is uploaded to Cloudinary first.
2. The new `secure_url` and `public_id` are saved to MongoDB.
3. Only after the database save succeeds is `deleteCloudinaryAsset()` called on the previous `public_id` / URL.

## 7. Common Debugging Tips
- **PDF fails to upload**: Ensure `uploadBufferToCloudinary` uses `resource_type: "raw"` for `.pdf` / `application/pdf`.
- **Cloudinary 401 on PDF**: `documentProxyHelper.js` automatically falls back to a signed Cloudinary download URL.
- **Missing `secure_url`**: Verify `CLOUDINARY_URL` is set in `Backend/.env` and restart the backend server.
