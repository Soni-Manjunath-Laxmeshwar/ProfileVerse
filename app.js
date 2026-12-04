const app = document.getElementById("app");
const keys = Object.keys(profiles);

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

const crumbs = (items) =>
  `<div class="crumb no-print"><a href="#/">Home</a> ${items
    .map((x) => ` / ${x.href ? `<a href="${x.href}">${esc(x.label)}</a>` : esc(x.label)}`)
    .join("")}</div>`;

const DOC_LABELS = {
  resume: { title: "Resume", upper: "RESUME PDF", icon: "▤", desc: "Upload and view the professional resume PDF." },
  biodata: { title: "Biodata", upper: "BIODATA PDF", icon: "♧", desc: "Upload and view the personal biodata PDF." }
};

let activeObjectUrls = [];
let renderToken = 0;

function trackObjectUrl(blob) {
  const url = URL.createObjectURL(blob);
  activeObjectUrls.push(url);
  return url;
}

function revokeObjectUrls() {
  for (const url of activeObjectUrls) {
    URL.revokeObjectURL(url);
  }
  activeObjectUrls = [];
}

function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    });
  } catch {
    return iso;
  }
}

const PdfStore = (() => {
  const DB_NAME = "profileverse-pdfs";
  const STORE_NAME = "documents";
  const DB_VERSION = 1;
  const memoryFallback = new Map();
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
    });
    return dbPromise;
  }

  function makeKey(profileId, docType) {
    return `${profileId}:${docType}`;
  }

  async function get(profileId, docType) {
    const key = makeKey(profileId, docType);
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return memoryFallback.get(key) || null;
    }
  }

  async function getAllMeta() {
    const map = {};
    try {
      const db = await openDb();
      const records = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      for (const rec of records) {
        map[rec.key] = {
          fileName: rec.fileName,
          fileSize: rec.fileSize,
          uploadedAt: rec.uploadedAt
        };
      }
      return map;
    } catch {
      for (const [k, rec] of memoryFallback.entries()) {
        map[k] = {
          fileName: rec.fileName,
          fileSize: rec.fileSize,
          uploadedAt: rec.uploadedAt
        };
      }
      return map;
    }
  }

  async function validatePdfFile(file) {
    if (!file) throw new Error("Please select a PDF file.");
    const hasPdfExt = /\.pdf$/i.test(file.name || "");
    const hasPdfMime = file.type === "application/pdf" || file.type === "application/x-pdf" || file.type === "";
    if (!hasPdfExt && file.type !== "application/pdf") {
      throw new Error("Only PDF (.pdf) files are supported.");
    }
    if (!hasPdfMime && !hasPdfExt) {
      throw new Error("Selected file is not a valid PDF document.");
    }
    if (file.size === 0) {
      throw new Error("The selected PDF file is empty.");
    }
    const headerBuf = await file.slice(0, 5).arrayBuffer();
    const header = new TextDecoder("ascii").decode(headerBuf);
    if (header !== "%PDF-") {
      throw new Error("The selected file does not appear to be a valid PDF document.");
    }
  }

  async function save(profileId, docType, file) {
    await validatePdfFile(file);
    const key = makeKey(profileId, docType);
    const record = {
      key,
      profileId,
      docType,
      fileName: file.name || `${profileId}-${docType}.pdf`,
      fileSize: file.size,
      uploadedAt: new Date().toISOString(),
      blob: file
    };
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      memoryFallback.set(key, record);
    }
    return record;
  }

  async function remove(profileId, docType) {
    const key = makeKey(profileId, docType);
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      memoryFallback.delete(key);
    }
  }

  return { get, getAllMeta, save, remove };
})();

async function resolveDocument(profileId, docType) {
  const uploaded = await PdfStore.get(profileId, docType);
  if (uploaded && uploaded.blob) {
    return {
      source: "upload",
      fileName: uploaded.fileName,
      fileSize: uploaded.fileSize,
      uploadedAt: uploaded.uploadedAt,
      url: trackObjectUrl(uploaded.blob)
    };
  }
  const p = profiles[profileId];
  const staticPath = p ? (docType === "resume" ? p.resumePdf : p.biodataPdf) : "";
  if (staticPath) {
    const fileName = staticPath.split("/").pop() || `${profileId}-${docType}.pdf`;
    return {
      source: "static",
      fileName,
      fileSize: null,
      uploadedAt: null,
      url: staticPath
    };
  }
  return null;
}

function getProfileDocCount(p, metaMap) {
  const hasResume = Boolean(metaMap[`${p.id}:resume`] || p.resumePdf);
  const hasBio = Boolean(metaMap[`${p.id}:biodata`] || p.biodataPdf);
  return (hasResume ? 1 : 0) + (hasBio ? 1 : 0);
}

function card(p, metaMap = {}) {
  const count = getProfileDocCount(p, metaMap);
  const badgeText = count === 2 ? "2/2 PDFs ready" : count === 1 ? "1/2 PDFs ready" : "PDFs pending";
  const badgeClass = count === 2 ? "is-ready" : count === 1 ? "is-partial" : "is-empty";
  return `<article class="profile-card" style="--person:${p.color}" data-person="${p.id}" tabindex="0" role="link" aria-label="Open ${esc(p.name)} profile">
    <div class="card-top">
      <div class="avatar">${esc(p.initials)}</div>
      <span class="pdf-status-pill ${badgeClass}">${badgeText}</span>
    </div>
    <h3>${esc(p.name)}</h3>
    <p>${esc(p.intro)}</p>
    <span class="card-arrow">↗</span>
  </article>`;
}

function home(metaMap) {
  return `<div class="page">
    <section class="hero">
      <div>
        <div class="eyebrow">YOUR STORY, BEAUTIFULLY CONNECTED</div>
        <h1>Every identity<br>has a <span class="gradient-text">universe.</span></h1>
        <p class="hero-copy">A shared digital destination for four unique individuals. Upload and showcase Resume and Biodata PDFs for every profile — all in one elegant space.</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="#/profiles">Explore Profiles <span>↗</span></a>
          <a class="btn btn-ghost" href="#/about">Discover the platform</a>
        </div>
      </div>
      <div class="hero-art">
        <div class="orbit"></div>
        <div class="hero-core"><div class="core-symbol">P.</div><span>PROFILEVERSE</span></div>
        <div class="float-tag tag-one">✦ PDF Resume &amp; Biodata</div>
        <div class="float-tag tag-two">⌘ One connected space</div>
      </div>
    </section>
    <div class="section-head">
      <div>
        <div class="eyebrow">MEET THE PEOPLE</div>
        <h2>Explore our profiles</h2>
        <p>Choose a person to upload or view their Resume and Biodata PDFs.</p>
      </div>
      <a class="btn btn-ghost" href="#/profiles">View all profiles ↗</a>
    </div>
    <div class="profile-grid">${keys.map((k) => card(profiles[k], metaMap)).join("")}</div>
    <div class="section-head">
      <div>
        <div class="eyebrow">SIDE BY SIDE</div>
        <h2>Different paths. Shared space.</h2>
        <p>Check PDF status and compare uploaded Resumes or Biodatas side by side.</p>
      </div>
      <a class="btn btn-primary" href="#/compare">Compare profiles ↗</a>
    </div>
  </div>`;
}

function profilesPage(metaMap) {
  return `<div class="page">
    ${crumbs([{ label: "Our Profiles" }])}
    <div class="eyebrow">THE PEOPLE BEHIND THE PROFILES</div>
    <h1 class="page-title">Choose your digital space.</h1>
    <p class="hero-copy">Select a profile to upload, preview, or download its Resume and Biodata PDFs.</p>
    <div class="toolbar">
      <div class="search-wrap">
        <span class="search-icon">⌕</span>
        <input id="profileSearch" type="search" placeholder="Search a person..." aria-label="Search profiles">
      </div>
      <span class="eyebrow">04 PROFILES</span>
    </div>
    <div class="profile-grid" id="profileGrid">${keys.map((k) => card(profiles[k], metaMap)).join("")}</div>
    <div id="noResults" class="empty-state" hidden>No matching profile found. Try another name.</div>
  </div>`;
}

function dashboardChoiceCard(p, docType, metaMap) {
  const meta = DOC_LABELS[docType];
  const uploaded = metaMap[`${p.id}:${docType}`];
  const staticPath = docType === "resume" ? p.resumePdf : p.biodataPdf;
  const hasDoc = Boolean(uploaded || staticPath);
  const statusLabel = uploaded
    ? `✓ ${esc(uploaded.fileName)} (${formatBytes(uploaded.fileSize)})`
    : staticPath
      ? `✓ Bundled PDF (${esc(staticPath.split("/").pop())})`
      : "No PDF uploaded yet";

  return `<article class="choice-card glass">
    <div class="choice-head">
      <div class="choice-icon">${meta.icon}</div>
      <span class="pdf-status-pill ${hasDoc ? "is-ready" : "is-empty"}">${hasDoc ? "PDF Ready" : "Upload Required"}</span>
    </div>
    <h2>${meta.title} PDF</h2>
    <p>${meta.desc}</p>
    <div class="choice-file-info ${hasDoc ? "" : "is-muted"}">${statusLabel}</div>
    <div class="choice-actions">
      <a class="btn btn-primary" href="#/profile/${p.id}/${docType}">${hasDoc ? `View ${meta.title} ↗` : `Upload ${meta.title} PDF ↗`}</a>
      <button type="button" class="btn btn-ghost quick-upload-btn" data-quick-upload="${docType}">${hasDoc ? "Replace PDF" : "Choose File"}</button>
    </div>
    <input type="file" accept=".pdf,application/pdf" class="sr-only-input" id="quickInput-${docType}">
  </article>`;
}

function dashboard(id, metaMap) {
  const p = profiles[id];
  if (!p) return notFound();
  return `<div class="page" style="--person:${p.color}">
    ${crumbs([{ label: "Our Profiles", href: "#/profiles" }, { label: p.name }])}
    <section class="profile-banner glass">
      <div class="avatar">${esc(p.initials)}</div>
      <div>
        <div class="eyebrow">PERSONAL DIGITAL SPACE</div>
        <h1>Welcome to ${esc(p.name)}'s Digital Space</h1>
        <p>${esc(p.role)} · Upload and view Resume and Biodata PDF documents.</p>
      </div>
    </section>
    <div id="dashAlert" class="pdf-alert" hidden></div>
    <div class="choice-grid">
      ${dashboardChoiceCard(p, "resume", metaMap)}
      ${dashboardChoiceCard(p, "biodata", metaMap)}
    </div>
    <div class="notice">Uploaded PDFs are saved locally in your browser (IndexedDB) so they stay available across refreshes on this device.</div>
  </div>`;
}

function documentPage(id, docType, doc, alertMsg = "") {
  const p = profiles[id];
  if (!p) return notFound();
  const meta = DOC_LABELS[docType];
  const hasDoc = Boolean(doc);

  return `<div class="page" style="--person:${p.color}">
    ${crumbs([{ label: p.name, href: `#/profile/${id}` }, { label: `${meta.title} PDF` }])}
    <div class="resume-layout">
      <aside class="resume-side glass no-print">
        <div class="avatar">${esc(p.initials)}</div>
        <div>
          <div class="eyebrow">${meta.upper}</div>
          <h2>${esc(p.fullName)}</h2>
          <p>${esc(p.role)}</p>
        </div>
        ${
          hasDoc
            ? `<div class="pdf-meta-list">
                <div class="info-row"><span>File</span><b title="${esc(doc.fileName)}">${esc(doc.fileName)}</b></div>
                ${doc.fileSize !== null ? `<div class="info-row"><span>Size</span><b>${formatBytes(doc.fileSize)}</b></div>` : ""}
                ${doc.uploadedAt ? `<div class="info-row"><span>Uploaded</span><b>${esc(formatDate(doc.uploadedAt))}</b></div>` : ""}
                <div class="info-row"><span>Source</span><b>${doc.source === "upload" ? "Browser Upload" : "Project File"}</b></div>
              </div>`
            : `<div class="notice">No ${meta.title.toLowerCase()} PDF uploaded yet for ${esc(p.name)}.</div>`
        }
        <div class="side-actions">
          ${
            hasDoc
              ? `<a class="btn btn-primary" href="${esc(doc.url)}" download="${esc(doc.fileName)}">⇩ Download PDF</a>
                 <a class="btn btn-ghost" href="${esc(doc.url)}" target="_blank" rel="noopener">↗ Open in New Tab</a>
                 <button type="button" class="btn btn-ghost" id="choosePdfBtn">↻ Replace PDF</button>
                 ${doc.source === "upload" ? `<button type="button" class="btn btn-danger" id="removePdfBtn">✕ Remove PDF</button>` : ""}`
              : `<button type="button" class="btn btn-primary" id="choosePdfBtn">⇧ Upload ${meta.title} PDF</button>`
          }
          <a class="btn btn-ghost" href="#/profile/${id}">← Back to Profile</a>
        </div>
        <input type="file" accept=".pdf,application/pdf" id="pdfFileInput" class="sr-only-input">
      </aside>
      <article class="pdf-stage glass" id="pdfDropTarget">
        <div class="resume-heading">
          <div>
            <h1>${esc(p.fullName)} — ${meta.title}</h1>
            <p>${hasDoc ? `Showing ${esc(doc.fileName)}` : `Upload a .pdf file to display ${esc(p.name)}'s ${meta.title.toLowerCase()}.`}</p>
          </div>
          <span class="pdf-status-pill ${hasDoc ? "is-ready" : "is-empty"}">${hasDoc ? "PDF Loaded" : "Awaiting PDF"}</span>
        </div>
        <div id="docAlert" class="pdf-alert ${alertMsg ? "is-error" : ""}" ${alertMsg ? "" : "hidden"}>${esc(alertMsg)}</div>
        ${
          hasDoc
            ? `<div class="pdf-viewer-wrap">
                 <iframe class="pdf-frame" src="${esc(doc.url)}#toolbar=1&navpanes=0" title="${esc(p.name)} ${meta.title} PDF"></iframe>
               </div>
               <div class="pdf-replace-strip no-print">
                 <span>Want to update this document? Drag &amp; drop a new PDF onto this panel or click <b>Replace PDF</b>.</span>
               </div>`
            : `<div class="pdf-dropzone" id="pdfDropzone" tabindex="0" role="button" aria-label="Upload ${meta.title} PDF">
                 <div class="drop-icon">⇧</div>
                 <h3>Upload ${esc(p.name)}'s ${meta.title} PDF</h3>
                 <p>Drag and drop a <b>.pdf</b> file here, or click to browse from your device.</p>
                 <button type="button" class="btn btn-primary" id="dropBrowseBtn">Choose PDF File</button>
                 <small>Accepted format: PDF (.pdf) • Stored locally in your browser</small>
               </div>`
        }
      </article>
    </div>
  </div>`;
}

function compare(metaMap) {
  return `<div class="page">
    ${crumbs([{ label: "Compare Profiles" }])}
    <div class="eyebrow">PROFILEVERSE / DISCOVER</div>
    <h1 class="page-title">Compare profiles.</h1>
    <p class="hero-copy">Select any two people to compare their uploaded Resume and Biodata PDFs side by side.</p>
    <div class="compare-controls">
      <select id="compareA" aria-label="First profile">${keys.map((k) => `<option value="${k}">${esc(profiles[k].name)}</option>`).join("")}</select>
      <select id="compareB" aria-label="Second profile">${keys.map((k, i) => `<option value="${k}" ${i === 1 ? "selected" : ""}>${esc(profiles[k].name)}</option>`).join("")}</select>
      <select id="compareDocType" aria-label="Document type to preview">
        <option value="resume">Preview: Resume PDFs</option>
        <option value="biodata">Preview: Biodata PDFs</option>
      </select>
    </div>
    <div id="compareResult" class="glass" style="padding:8px;overflow:auto"></div>
    <div id="comparePreviews" class="compare-pdf-grid"></div>
  </div>`;
}

async function renderCompareTable(token) {
  revokeObjectUrls();
  const aKey = document.getElementById("compareA").value;
  const bKey = document.getElementById("compareB").value;
  const previewType = document.getElementById("compareDocType").value;
  const a = profiles[aKey];
  const b = profiles[bKey];

  const [aRes, aBio, bRes, bBio] = await Promise.all([
    resolveDocument(aKey, "resume"),
    resolveDocument(aKey, "biodata"),
    resolveDocument(bKey, "resume"),
    resolveDocument(bKey, "biodata")
  ]);
  if (token !== renderToken) return;

  const formatCell = (p, docType, doc) => {
    if (!doc) {
      return `<span class="is-muted">Not uploaded</span> · <a class="inline-link" href="#/profile/${p.id}/${docType}">Upload PDF ↗</a>`;
    }
    const size = doc.fileSize !== null ? ` (${formatBytes(doc.fileSize)})` : "";
    return `<b>${esc(doc.fileName)}</b>${size}<br><a class="inline-link" href="#/profile/${p.id}/${docType}">Open Viewer ↗</a> · <a class="inline-link" href="${esc(doc.url)}" download="${esc(doc.fileName)}">Download</a>`;
  };

  document.getElementById("compareResult").innerHTML = `<table class="compare-table">
    <thead><tr><th>Category</th><th>${esc(a.name)}</th><th>${esc(b.name)}</th></tr></thead>
    <tbody>
      <tr><th>Role</th><td>${esc(a.role)}</td><td>${esc(b.role)}</td></tr>
      <tr><th>Overview</th><td>${esc(a.intro)}</td><td>${esc(b.intro)}</td></tr>
      <tr><th>Resume PDF</th><td>${formatCell(a, "resume", aRes)}</td><td>${formatCell(b, "resume", bRes)}</td></tr>
      <tr><th>Biodata PDF</th><td>${formatCell(a, "biodata", aBio)}</td><td>${formatCell(b, "biodata", bBio)}</td></tr>
    </tbody>
  </table>`;

  const previewDocs = previewType === "resume" ? [[a, aRes], [b, bRes]] : [[a, aBio], [b, bBio]];
  const label = DOC_LABELS[previewType].title;

  document.getElementById("comparePreviews").innerHTML = previewDocs
    .map(([p, doc]) => `
      <div class="compare-pdf-card glass" style="--person:${p.color}">
        <div class="compare-pdf-head">
          <div>
            <div class="eyebrow">${esc(p.name)}</div>
            <h3>${label} PDF</h3>
          </div>
          <a class="btn btn-ghost btn-sm" href="#/profile/${p.id}/${previewType}">${doc ? "Manage ↗" : "Upload ↗"}</a>
        </div>
        ${
          doc
            ? `<iframe class="pdf-compare-frame" src="${esc(doc.url)}#toolbar=0&navpanes=0" title="${esc(p.name)} ${label} PDF"></iframe>`
            : `<div class="compare-empty">
                 <p>No ${label.toLowerCase()} PDF uploaded for ${esc(p.name)} yet.</p>
                 <a class="btn btn-primary btn-sm" href="#/profile/${p.id}/${previewType}">Upload ${label} PDF</a>
               </div>`
        }
      </div>`)
    .join("");
}

function about() {
  return `<div class="page">
    ${crumbs([{ label: "About" }])}
    <div class="eyebrow">ABOUT THE PLATFORM</div>
    <h1 class="page-title">One hub. Four personal stories.</h1>
    <p class="hero-copy">PROFILEVERSE is a centralized digital identity platform where each individual's professional Resume and personal Biodata are uploaded and presented as PDF documents in one accessible experience.</p>
    <div class="about-grid">
      <article class="about-card glass"><div class="eyebrow">01 / PDF WORKFLOW</div><h3>Upload directly, no manual re-typing.</h3><p>Visitors or profile owners can upload Resume and Biodata PDFs directly in the browser, preview them inline, and download them anytime.</p></article>
      <article class="about-card glass"><div class="eyebrow">02 / DESIGN</div><h3>Personal, not ordinary.</h3><p>A refined dark/light interface, glass surfaces, and individual profile accents make every digital space feel distinct.</p></article>
      <article class="about-card glass"><div class="eyebrow">03 / LOCAL STORAGE</div><h3>Browser-persisted documents.</h3><p>Uploaded PDFs are stored locally in your browser's IndexedDB, or can optionally be linked from static project files in <code>data.js</code>.</p></article>
      <article class="about-card glass"><div class="eyebrow">04 / COMPARE</div><h3>Side-by-side PDF review.</h3><p>Compare any two profiles' uploaded Resumes or Biodatas side by side from the Compare page.</p></article>
    </div>
    <div class="notice">Before sharing or deploying publicly, verify that each uploaded PDF has the individual's consent.</div>
  </div>`;
}

function contact() {
  return `<div class="page">
    ${crumbs([{ label: "Contact" }])}
    <div class="eyebrow" style="text-align:center">GET IN TOUCH</div>
    <h1 class="page-title" style="text-align:center">Let's connect.</h1>
    <div class="contact-card glass">
      <h3>PROFILEVERSE project</h3>
      <p class="hero-copy">This is a demonstration contact page. Add the project team's approved email address and contact details in this section before publishing.</p>
      <div class="info-row"><span>Project</span><b>PROFILEVERSE – The Personal Portfolio Hub</b></div>
      <div class="info-row"><span>Email</span><b class="placeholder">[Add project email]</b></div>
      <div class="info-row"><span>Institution</span><b class="placeholder">[Add institution name]</b></div>
    </div>
  </div>`;
}

function notFound() {
  return `<div class="page not-found"><strong>404</strong><h1>Lost in the universe?</h1><p>This page doesn't exist or may have moved.</p><a class="btn btn-primary" href="#/">Return home ↗</a></div>`;
}

function showInlineAlert(el, message, isError = false) {
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("is-error", isError);
  el.classList.toggle("is-success", !isError);
  el.hidden = false;
}

function bindDashboardUpload(id) {
  const alertEl = document.getElementById("dashAlert");
  document.querySelectorAll("[data-quick-upload]").forEach((btn) => {
    const docType = btn.dataset.quickUpload;
    const input = document.getElementById(`quickInput-${docType}`);
    btn.addEventListener("click", () => input && input.click());
    if (input) {
      input.addEventListener("change", async () => {
        const file = input.files?.[0];
        input.value = "";
        if (!file) return;
        try {
          await PdfStore.save(id, docType, file);
          render();
        } catch (err) {
          showInlineAlert(alertEl, err.message || "Could not upload PDF.", true);
        }
      });
    }
  });
}

function bindDocumentPageEvents(id, docType) {
  const fileInput = document.getElementById("pdfFileInput");
  const chooseBtn = document.getElementById("choosePdfBtn");
  const browseBtn = document.getElementById("dropBrowseBtn");
  const removeBtn = document.getElementById("removePdfBtn");
  const dropTarget = document.getElementById("pdfDropTarget");
  const dropzone = document.getElementById("pdfDropzone");
  const alertEl = document.getElementById("docAlert");

  async function handleFile(file) {
    if (!file) return;
    try {
      await PdfStore.save(id, docType, file);
      render();
    } catch (err) {
      showInlineAlert(alertEl, err.message || "Failed to upload PDF.", true);
    }
  }

  if (chooseBtn && fileInput) {
    chooseBtn.addEventListener("click", () => fileInput.click());
  }
  if (browseBtn && fileInput) {
    browseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      fileInput.click();
    });
  }
  if (dropzone && fileInput) {
    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
      }
    });
  }
  if (fileInput) {
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      handleFile(file);
    });
  }
  if (removeBtn) {
    removeBtn.addEventListener("click", async () => {
      await PdfStore.remove(id, docType);
      render();
    });
  }
  if (dropTarget) {
    const activeTarget = dropzone || dropTarget;
    ["dragenter", "dragover"].forEach((evt) => {
      dropTarget.addEventListener(evt, (e) => {
        e.preventDefault();
        activeTarget.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach((evt) => {
      dropTarget.addEventListener(evt, (e) => {
        e.preventDefault();
        if (evt === "dragleave" && dropTarget.contains(e.relatedTarget)) return;
        activeTarget.classList.remove("is-dragover");
      });
    });
    dropTarget.addEventListener("drop", (e) => {
      const file = e.dataTransfer?.files?.[0];
      handleFile(file);
    });
  }
}

function setupSearch() {
  const input = document.getElementById("profileSearch");
  const grid = document.getElementById("profileGrid");
  const empty = document.getElementById("noResults");
  input.addEventListener("input", () => {
    const q = input.value.toLowerCase();
    let count = 0;
    grid.querySelectorAll(".profile-card").forEach((el) => {
      const show = profiles[el.dataset.person].name.toLowerCase().includes(q);
      el.hidden = !show;
      if (show) count++;
    });
    empty.hidden = count > 0;
  });
}

async function render() {
  const token = ++renderToken;
  revokeObjectUrls();
  const route = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);

  let html = "";
  if (!route.length) {
    const metaMap = await PdfStore.getAllMeta();
    if (token !== renderToken) return;
    html = home(metaMap);
  } else if (route[0] === "profiles") {
    const metaMap = await PdfStore.getAllMeta();
    if (token !== renderToken) return;
    html = profilesPage(metaMap);
  } else if (route[0] === "profile" && route.length === 2) {
    const metaMap = await PdfStore.getAllMeta();
    if (token !== renderToken) return;
    html = dashboard(route[1], metaMap);
  } else if (route[0] === "profile" && (route[2] === "resume" || route[2] === "biodata")) {
    const doc = profiles[route[1]] ? await resolveDocument(route[1], route[2]) : null;
    if (token !== renderToken) return;
    html = documentPage(route[1], route[2], doc);
  } else if (route[0] === "compare") {
    const metaMap = await PdfStore.getAllMeta();
    if (token !== renderToken) return;
    html = compare(metaMap);
  } else if (route[0] === "about") {
    html = about();
  } else if (route[0] === "contact") {
    html = contact();
  } else {
    html = notFound();
  }

  app.innerHTML = html;
  window.scrollTo({ top: 0, behavior: "instant" });
  document.querySelectorAll("[data-nav]").forEach((a) =>
    a.classList.toggle("active", a.dataset.nav === (route[0] || "home"))
  );
  document.getElementById("mainNav").classList.remove("open");

  if (route[0] === "profiles") {
    setupSearch();
  } else if (route[0] === "profile" && route.length === 2 && profiles[route[1]]) {
    bindDashboardUpload(route[1]);
  } else if (route[0] === "profile" && (route[2] === "resume" || route[2] === "biodata") && profiles[route[1]]) {
    bindDocumentPageEvents(route[1], route[2]);
  } else if (route[0] === "compare") {
    document.getElementById("compareA").addEventListener("change", () => renderCompareTable(token));
    document.getElementById("compareB").addEventListener("change", () => renderCompareTable(token));
    document.getElementById("compareDocType").addEventListener("change", () => renderCompareTable(token));
    renderCompareTable(token);
  }
}

document.addEventListener("click", (e) => {
  const cardEl = e.target.closest("[data-person]");
  if (cardEl) location.hash = `/profile/${cardEl.dataset.person}`;
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-person]")) {
    e.preventDefault();
    location.hash = `/profile/${e.target.dataset.person}`;
  }
});
window.addEventListener("hashchange", render);
document.getElementById("mobileMenu").addEventListener("click", () =>
  document.getElementById("mainNav").classList.toggle("open")
);
document.getElementById("themeToggle").addEventListener("click", () => {
  document.body.classList.toggle("light");
  localStorage.setItem("profileverse-theme", document.body.classList.contains("light") ? "light" : "dark");
});
if (localStorage.getItem("profileverse-theme") === "light") document.body.classList.add("light");
document.getElementById("backTop").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
window.addEventListener("scroll", () =>
  document.getElementById("backTop").classList.toggle("show", window.scrollY > 450)
);
document.getElementById("year").textContent = new Date().getFullYear();
window.addEventListener("load", () => setTimeout(() => document.getElementById("loader").classList.add("hide"), 450));
render();
