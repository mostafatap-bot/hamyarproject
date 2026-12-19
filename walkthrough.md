# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unsanitized Print HTML | `components/contracts/ContractWizardModal.tsx` | 4462 | User-supplied contract fields (title, number, parties, WBS rows, notes, and revisions) were interpolated directly into the printable contract summary HTML template. | High | Fixed | Wrapped every interpolated dynamic field in `escapeHtml(...)` and coerced numeric quantities/durations with `Number(...)` before rendering the print document. |
| Unsanitized Audit Log HTML Export | `pages/Projects.tsx` | 2605 | Audit log filter titles, usernames, actions, and detail strings were written directly into the printable PDF/HTML export markup without escaping. | High | Fixed | Escaped report titles, user filters, timestamps, and every audit log cell via `escapeHtml(...)` before passing HTML to `triggerSynchronousPortalPrint`. |
| Unsanitized Contract Summary Print HTML | `pages/CbsContracts.tsx` | 1603 | Contract titles, numbers, project names, parties, dates, revisions, and warranty fields were interpolated raw into the printable contract summary HTML. | High | Fixed | Applied `escapeHtml(...)` across all text and metadata fields inside `handlePrintContractSummary`. |
| Unsanitized Print HTML & Signature Image Sources | `pages/CbsStatements.tsx` | 3736 | Financial statement tree node codes/titles, signatory details, and logo/signature image URLs were injected into printable statement HTML without escaping or URL scheme validation. | High | Fixed | Escaped all text and title attributes with `escapeHtml(...)` and gated every `<img>` `src` through `safePrintImgSrc` to permit only safe raster data URIs, HTTPS/relative paths, or script-free SVG data URIs while blocking `javascript:` and event attributes. |
| Hardcoded Audit Actor Fallbacks | `pages/Projects.tsx` | 2549 | Several audit log and note creation handlers defaulted to a hardcoded developer email/username fallback instead of the authenticated user or a generic system marker. | Low | Fixed | Replaced hardcoded personal identifier fallbacks across `pages/Projects.tsx` and `pages/CbsContracts.tsx` with `currentUser?.username || 'system'`. |
| Server-Side Sync Bypass for Materials Governance | `server.ts` | 2246 | Non-admin sync, delta-sync, and notification document-write endpoints did not enforce org-custody immutability, final-freeze locking, or QC field boundaries on `hamyar_mrs`, `hamyar_mivs`, `hamyar_mrvs`, `hamyar_stocktaking`, and `hamyar_material_catalog`. | High | Fixed | Added `mergeNonAdminMaterialsDocs` and `mergeNonAdminMaterialCatalog` to `/api/database/sync` and `/api/database/delta-sync`, enforced cross-org custody immutability and QC field protection for contractors, and added all five material keys to `serverGuardedWorkflowKeys` in `/api/notifications/send`. |
| Unvalidated Signature Logos & CSS Print Metadata | `services/officialReportTemplate.ts` | 1426 | Signatory signature URLs, org logos, and `@page` footer `docCode` strings in official Materials/PMIS report templates were interpolated directly into `src` attributes and CSS strings without validation. | High | Fixed | Added `sanitizeSafeImageSrc(...)` (permitting only base64 raster data URIs or safe `/...` / `https?://` paths without attribute metacharacters) and `sanitizeCssString(...)` before rendering signatures, org logos, and CSS footer rules. |
| Unsandboxed Print Preview Iframe | `src/components/technical-office/MaterialsOfficialPrintModal.tsx` | 823 | The official Materials print preview rendered `srcDoc` inside an unsandboxed `<iframe>`, sharing parent-origin script privileges. | Medium | Fixed | Added `sandbox="allow-same-origin allow-modals"` on the preview `<iframe>` so scripts inside `srcDoc` cannot execute while height calculation and `window.print()` continue to function. |
| CSV Formula Injection in Materials Export | `services/materialsReportTemplate.ts` | 1734 | Exported CSV cells in `exportMaterialsReportCsv` did not neutralize leading formula characters (`=`, `+`, `-`, `@`, tab, carriage return) in string fields such as material names, suppliers, or remarks. | Medium | Fixed | Prefixed string cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a leading single quote `'` inside `escapeCsvCell(...)` while preserving numeric cells cleanly. |
| Edit-Mode Multi-Role Approval Spoofing & QC Custody Gap | `pages/MaterialsControlTab.tsx` | 1697 | Edit mode for MRS/MIV forms only enforced `canUserApproveMaterialRole` on newly created docs, and Consultant/Employer QC specialists without `TECHNICAL_OFFICE.edit` were locked out of releasing MRS laboratory QC results. | Medium | Fixed | Enforced `canUserApproveMaterialRole` across all 9 approval slots in both Create and Edit modes, added scoped `isQcOnlyEditMode` preserving commercial quantities/prices, and updated `services/workflowService.ts` (`getAvailableActions` & `canEdit`) for `QUALITY_CONTROL` specialists. |

> **Dependency Notice**: A read-only production dependency audit (`npm audit --omit=dev`) identified 11 advisories (`1 critical`, `7 high`, `3 moderate`): `jspdf` (critical, fix available), `xlsx` (high, no upstream fix available), `dompurify`, `nanoid`, `postcss`, `react-router`, `source-map-js`, `ws` (high, fixes available), and `fflate`, `protobufjs`, `react-router-dom` (moderate, fixes available). Client XLSX imports execute only on explicit authenticated user file selection, and upstream dependency upgrades should be scheduled in a dedicated maintenance pass with regression testing.

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Authentication & Password Storage | `server.ts` | Password verification uses PBKDF2-SHA256 (`crypto.pbkdf2` / `pbkdf2Sync`) with per-user salts and constant-time `crypto.timingSafeEqual` comparisons, plus brute-force rate limiting on login/verification endpoints. |
| API Route Access Control | `server.ts` | Protected database, snapshot, and credential management routes enforce `requireAuth` JWT validation and role checks via `requireRoles('SYSTEM_ADMIN', ...)`. |
| Database Queries | `server.ts` | All SQLite persistence operations use parameterized `db.prepare(...).run/get(...)` statements rather than concatenated SQL strings. |
| Contract Approval Governance | `pages/Projects.tsx` | Non-admin Project Managers (`ORG_ADMIN`) register contracts into `PENDING_APPROVAL` and edits to approved contracts create change requests rather than mutating active baselines directly; `SYSTEM_ADMIN` final approval syncs WBS, CPM, and financial contracts atomically. |
| Materials Inventory & Execution Hard-Stops | `services/materialsInventoryEngine.ts` | Enforces laboratory QC quarantine locks, free-balance caps on MIV issues, net-issued return caps on MRV returns, composite normalized SKU+unit matching, and MIV-quota hard-stops on Execution Daily Reports. |
| Storage Quota & Sync Resilience | `services/globalCacheService.ts` | Transparent `Storage.prototype` overflow protection spills heavy archive keys (`hamyar_drawings`, drafts, logs) into an in-memory map mirrored by `DatabaseBackupService.getAllHamyarKeys()` so SQLite delta-sync completes without `QuotaExceededError` crashes. |

---

## PoC Verification

### 1. Contract Wizard Printable Summary Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized HTML Rendering |
| Impact | High |
| Affected File | `components/contracts/ContractWizardModal.tsx:4462` |
| Test Scenario | Register a contract whose title or WBS activity name contains `<img src=x onerror=alert(1)>` and open the printable contract summary preview. |

#### How It Was Fixed
Every dynamic value in `handlePrintWizardPreview` (currency, title, contract number, party names, schedule row IDs/names, and revision notes) is passed through `escapeHtml(...)` before building the print HTML string.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious title `<img src=x onerror=alert(1)>` enters Step 1/Step 3 state | Stored as plain React string |
| 2 | User triggers `handlePrintWizardPreview()` at `components/contracts/ContractWizardModal.tsx:4462` | Reaches print template builder |
| 3 | `escapeHtml(basics.title)` at line 4484 converts `<`, `>`, `&`, `"`, `'` to HTML entities (`&lt;img ...&gt;`) | Script markup neutralized into literal text |
| 4 | Resulting HTML renders in print container | **Handled Safely** |

#### Conclusion
**Fix Verified** - Injected markup is rendered strictly as escaped plain text and cannot execute script in the print preview.

---

### 2. Project Audit Log HTML Export Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized HTML Rendering |
| Impact | High |
| Affected File | `pages/Projects.tsx:2605` |
| Test Scenario | Trigger an audit trail entry or filter title containing `<svg onload=alert(1)>` and export the audit log report. |

#### How It Was Fixed
`handleExportAuditPDF` now sanitizes `titleStr`, `selectedUser`, timestamps, and every `log.date`, `log.user`, `log.action`, and `log.details` field with `escapeHtml(...)` prior to invoking `triggerSynchronousPortalPrint`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Audit record with `<svg onload=alert(1)>` in `details` is passed to `handleExportAuditPDF` | Enters export builder at `pages/Projects.tsx:2605` |
| 2 | Line 2659 calls `${escapeHtml(log.details || '')}` | Angle brackets encoded to `&lt;svg...&gt;` |
| 3 | `triggerSynchronousPortalPrint` receives sanitized table cells | **Handled Safely** |

#### Conclusion
**Fix Verified** - Untrusted strings in exported audit reports cannot create active DOM elements or event handlers.

---

### 3. CBS Contract Printable Summary Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized HTML Rendering |
| Impact | High |
| Affected File | `pages/CbsContracts.tsx:1603` |
| Test Scenario | Store `<script>alert(1)</script>` or `"><img src=x onerror=alert(1)>` in a contract title, contractor name, or revision reference and click Print Contract Summary. |

#### How It Was Fixed
`handlePrintContractSummary` now passes `contract.currency`, `contract.number`, `activeProjectObj?.title`, party names, dates, warranty banks/references, and revision fields through `escapeHtml(...)`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Printable contract summary invokes `handlePrintContractSummary(contract)` | Enters template formatter at `pages/CbsContracts.tsx:1603` |
| 2 | Lines 1609–1709 call `escapeHtml(...)` on each dynamic string field | HTML metacharacters escaped |
| 3 | Formatted print HTML displays literal text only | **Handled Safely** |

#### Conclusion
**Fix Verified** - Contract summary printouts escape all dynamic fields and prevent markup or script injection.

---

### 4. Financial Statement Print HTML & Signature Image URI Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized HTML & Image Source Rendering |
| Impact | High |
| Affected File | `pages/CbsStatements.tsx:3736` |
| Test Scenario | Supply `javascript:alert(1)` or an SVG data URI containing `<script>...</script>` / `onload=` inside an organization logo or signatory signature field and print a statement. |

#### How It Was Fixed
All text and `title="..."` attributes inside `buildTreeHtmlRows`, `renderPrintSigItem`, and the print document header are escaped via `escapeHtml(...)`, while all logo/signature `src` values must pass `safePrintImgSrc` (allowing only safe raster base64 images, `https://` or `/...` paths, or SVG data URIs verified free of `<script`, inline `on*=`, and `javascript:`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious `javascript:alert(1)` or `<script>` SVG logo reaches `renderPrintSigItem` / logo binding | Enters `safePrintImgSrc` at `pages/CbsStatements.tsx:3795` |
| 2 | Regex scheme check rejects `javascript:` and SVG event/script check rejects active content | Returns empty string `''` |
| 3 | Signatory metadata (`name`, `title`, `orgName`, `date`) passes through `escapeHtml(...)` at lines 3814–3818 | Attribute and body contexts escaped |
| 4 | Statement prints with safe/omitted image tags | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither unsafe image URIs nor injected text attributes can execute scripts during financial statement printing.

---

### 5. Hardcoded Personal Account Fallbacks in Audit Trails
#### Summary
| Field | Value |
|---|---|
| Issue Type | Hardcoded Identity Fallback |
| Impact | Low |
| Affected File | `pages/Projects.tsx:2549` |
| Test Scenario | Execute a contract workflow or audit log mutation when `currentUser?.username` is unavailable. |

#### How It Was Fixed
Removed hardcoded personal email/username literals across `pages/Projects.tsx` and `pages/CbsContracts.tsx`, substituting `currentUser?.username || 'system'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Workflow handler constructs an audit entry (`pages/Projects.tsx:2549` / `pages/CbsContracts.tsx:572`) | Resolves actor identity |
| 2 | Expression evaluates `currentUser?.username || 'system'` | Uses active session user or neutral `'system'` label |
| 3 | Hardcoded developer identity never appears in saved records | **Handled Safely** |

#### Conclusion
**Fix Verified** - Audit logs accurately reflect the signed-in user or `'system'` without leaking hardcoded personal accounts.

---

### 6. Materials Server-Side Custody, Final-Freeze & QC Forgery Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Server-Side Authorization & State Enforcement |
| Impact | High |
| Affected File | `server.ts:2246` |
| Test Scenario | A Contractor user submits a crafted `/api/database/delta-sync` or `/api/notifications/send` payload setting `qcStatus: "APPROVED"`, `workflowStatus: "APPROVED_BY_EMPLOYER"`, `isFinalFrozen: false`, or attempting to alter/delete a document held in Consultant/Employer custody. |

#### How It Was Fixed
`mergeNonAdminMaterialsDocs` and `mergeNonAdminMaterialCatalog` now merge every material voucher and catalog payload in `/api/database/sync` and `/api/database/delta-sync`, and all five keys (`hamyar_mrs`, `hamyar_mivs`, `hamyar_mrvs`, `hamyar_stocktaking`, `hamyar_material_catalog`) are blocked from direct overwrite in `/api/notifications/send` via `serverGuardedWorkflowKeys`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Forged payload arrives at `/api/notifications/send`, `/api/database/sync`, or `/api/database/delta-sync` | Enters guarded endpoint handler |
| 2 | `/api/notifications/send` rejects write via `serverGuardedWorkflowKeys` at `server.ts:5181`; sync endpoints invoke `mergeNonAdminMaterialsDocs` at `server.ts:2246` | Custody and freeze checks run |
| 3 | Lines 2289–2372 keep existing `isFinalFrozen` and handed-off custody docs immutable, reset unauthorized `qcStatus`/`testSheetNo`, and block status elevation beyond the actor's org tier | **Handled Safely** |

#### Conclusion
**Fix Verified** - Client-forged status transitions, unfreeze attempts, cross-org deletions, and contractor QC overrides are rejected server-side.

---

### 7. Official Materials Report Signature URI & CSS Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized Image URI & CSS Metadata Interpolation |
| Impact | High |
| Affected File | `services/officialReportTemplate.ts:1426` |
| Test Scenario | Render an official MRS printout containing `<img src=x onerror=alert(1)>` in `supplierName`, `javascript:alert(1)` or an SVG script URI in `sig.signature`, or quotes/braces in `docCode`. |

#### How It Was Fixed
`sanitizeSafeImageSrc` permits only base64 raster data URIs (`png|jpeg|jpg|gif|webp|bmp|x-icon`) or clean `/...` and `https?://` URLs encoded with `escapeHtml`, while `sanitizeCssString` strips CSS delimiters from `docCode` and `buildOfficialMaterialsReportParts` HTML-escapes all table and header text.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious supplier string and `javascript:` / `image/svg+xml` signatures enter `buildOfficialMaterialsReportParts` | Enters HTML and signatory builders |
| 2 | `escapeHtml` encodes supplier tags and `sanitizeSafeImageSrc` (`services/officialReportTemplate.ts:1426`) returns `''` for unsafe image schemes | Active markup & URIs neutralized |
| 3 | Resulting `bodyHtml` contains escaped literal text and no injected `<img>` URI | **Handled Safely** |

#### Conclusion
**Fix Verified** - Executed E2E report check confirmed all supplier HTML tags are escaped and both `javascript:` and SVG data URI signatures are stripped.

---

### 8. Print Preview Iframe Privilege Restriction
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsandboxed Iframe Rendering |
| Impact | Medium |
| Affected File | `src/components/technical-office/MaterialsOfficialPrintModal.tsx:823` |
| Test Scenario | Render a report preview inside the official Materials print modal and verify script execution inside `srcDoc`. |

#### How It Was Fixed
Configured the preview `<iframe>` with `sandbox="allow-same-origin allow-modals"` so embedded markup cannot execute JavaScript while parent height measurement and `contentWindow.print()` remain functional.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `MaterialsOfficialPrintModal` renders preview HTML via `srcDoc` | Iframe mounts with sandbox attribute |
| 2 | Browser enforces `sandbox="allow-same-origin allow-modals"` (omitting `allow-scripts`) at `MaterialsOfficialPrintModal.tsx:823` | Script execution blocked by browser sandbox |
| 3 | Same-origin height calculation and print dialog proceed normally | **Handled Safely** |

#### Conclusion
**Fix Verified** - Script execution inside the print preview document is disabled at the browser sandbox boundary.

---

### 9. CSV Spreadsheet Formula Injection in Materials Reports
#### Summary
| Field | Value |
|---|---|
| Issue Type | CSV Formula Injection |
| Impact | Medium |
| Affected File | `services/materialsReportTemplate.ts:1734` |
| Test Scenario | Export a Materials CSV report whose item description or remark starts with `=CMD()`, `+1+2`, `-2+3`, or `@SUM(A1)`. |

#### How It Was Fixed
`escapeCsvCell` inside `exportMaterialsReportCsv` now prefixes any string value beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` with a single quote `'` before standard CSV quoting, while leaving genuine finite numeric values unquoted.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Formula strings such as `=CMD()` or `@SUM(A1)` enter `exportMaterialsReportCsv` | Passes into `escapeCsvCell` |
| 2 | Regex `/^[=+\-@\t\r]/` at `services/materialsReportTemplate.ts:1739` prepends `'` | Cell neutralized as plain text in spreadsheets |
| 3 | Numeric `-5` returns `'-5'` while string `'=CMD()'` outputs `"'=CMD()"` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Verified in test assertions that formula-prefixed strings are quoted as literals and spreadsheets will not evaluate them as expressions.

---

### 10. Edit-Mode Role Signature Bypass & QC Specialist Access Lockout
#### Summary
| Field | Value |
|---|---|
| Issue Type | Inconsistent Role Field Enforcement & Missing QC Edit Routing |
| Impact | Medium |
| Affected File | `pages/MaterialsControlTab.tsx:1697` |
| Test Scenario | An unauthorized user modifies another role's approval payload when saving an edited MRS/MIV record, OR an assigned Consultant QC specialist (holding `QUALITY_CONTROL` write permissions without `TECHNICAL_OFFICE.edit`) attempts to open and release an MRS record. |

#### How It Was Fixed
Edit mode in `handleSaveMrs` and `handleSaveMiv` now checks `canUserApproveMaterialRole(roleId)` across all 9 approval keys, `canOpenMrsForQcOnly` restricts QC-only reviewers to `qcStatus`/`testSheetNo`/their tier approval while preserving commercial quantities and prices, and `services/workflowService.ts` grants `QUALITY_CONTROL` specialists `canEdit` and `APPROVE`/`REJECT`/`REASSIGN` actions on assigned MRS records.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Assigned Consultant QC specialist receives `MRS-101` (`SENT_TO_CONSULTANT`) without `TECHNICAL_OFFICE.edit` | `WorkflowService.getAvailableActions` checks `isMrsQcSpecialist` |
| 2 | Specialist opens modal in `isQcOnlyEditMode`, sets `qcStatus: "APPROVED"`, and clicks `APPROVE` | Only QC fields and authorized signature slot persist |
| 3 | Forged edits to other tier `...Approval` keys are discarded via `preservedApprovals` at `MaterialsControlTab.tsx:1699` | **Handled Safely** |

#### Conclusion
**Fix Verified** - End-to-end simulation confirmed QC specialists can release laboratory quarantine while unauthorized edit-mode approval overrides are discarded.

