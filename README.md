# PROFILEVERSE — The Personal Portfolio Hub

A responsive, single-page portfolio directory built with HTML5, CSS3 and vanilla JavaScript. It includes four profile dashboards, eight PDF document hubs (four Resumes + four Biodatas), global navigation, search, side-by-side PDF comparison, and dark/light theme switching.

## Run locally
1. Open the `profileverse` folder in VS Code.
2. Open `index.html` in a browser, or use the VS Code **Live Server** extension and click **Go Live**.
3. No `npm install`, build step, backend or API key is required.

## Upload Resume & Biodata PDFs
- Select any profile (Mansi, Muktha, Soni, or Prabhavati) and open **Resume PDF** or **Biodata PDF** (or use the quick **Choose File / Replace PDF** button on the profile dashboard).
- Drag and drop a `.pdf` file or browse from your device.
- Uploaded PDFs are validated (`.pdf` and `%PDF-` header check) and saved locally in your browser via **IndexedDB**, so they persist across refreshes on your device.
- From each document page you can preview the PDF inline, **Download PDF**, **Open in New Tab**, **Replace PDF**, or **Remove PDF**.

### Optional static PDF paths (`data.js`)
If you want to bundle pre-existing PDF files with the project (for hosting or sharing), place your `.pdf` files in a subfolder (for example `pdfs/muktha-resume.pdf`) and set `resumePdf` / `biodataPdf` in `data.js`. Browser-uploaded PDFs take priority over bundled paths when present.

## Main features
- Home → select person → Resume PDF / Biodata PDF upload & viewer
- Drag-and-drop and file-picker PDF uploads persisted in IndexedDB
- Live PDF status badges (`PDFs ready` / `Upload Required`) on cards and dashboards
- Inline PDF preview, Download PDF, Open in New Tab, Replace, and Remove
- Side-by-side Resume/Biodata PDF comparison on the **Compare** page
- Global profile search (**Our Profiles** page)
- Dark / light theme toggle (preference saved in `localStorage`)
- Responsive mobile navigation, back-to-top control, loading screen, 404 page

## Project structure
```text
profileverse/
├── index.html
├── README.md
├── styles.css
├── data.js
└── app.js
```
