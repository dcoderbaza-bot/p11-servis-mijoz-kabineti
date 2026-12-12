# 🛠️ TechFix Servis Kabineti (`P11`) — Telefon va noutbuk ta’mirlash servisining mijoz kabineti

[![CI/CD — Testlar va GitHub Pages](https://github.com/dcoderbaza-bot/p11-servis-mijoz-kabineti/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/dcoderbaza-bot/p11-servis-mijoz-kabineti/actions)
![Loyiha kodi](https://img.shields.io/badge/DIK1305-P11_Loyiha-2563eb)
![Reliz](https://img.shields.io/badge/Release-v1.3.0-059669)
![Security](https://img.shields.io/badge/Security-3_Role_RBAC_%2B_IDOR_%2B_CSP-0f172a)

> **Universitet:** Cyber University · Dasturiy injiniringga kirish (`DIK1305`, 2026–2027 o‘quv yili)  
> **Talaba:** Temirov Dilshod Dilmurod o‘g‘li (`SWE25-102A`)  
> **O‘qituvchi:** Katta o‘qituvchi Ergashev Muhammadsodiq  

---

## 🌐 Jonli Havolalar (100% Bepul Bulutli Infratuzilma)

| Muhit / Dalil | To‘g‘ridan-to‘g‘ri havola |
| :--- | :--- |
| **🚀 Jonli Full-Stack Ilova (Vercel + Real Backend)** | **https://p11-servis-mijoz-kabineti.vercel.app/** |
| **🌐 Zaxira Statik Ilova (GitHub Pages)** | **https://dcoderbaza-bot.github.io/p11-servis-mijoz-kabineti/** |
| **📐 Bosiladigan UI/UX Prototip Studiyasi (`A10`)** | **https://p11-servis-mijoz-kabineti.vercel.app/prototype.html** |
| **🔀 Asosiy Biznes Qoidasi Merged PR (`#1`)** | **https://github.com/dcoderbaza-bot/p11-servis-mijoz-kabineti/pull/1** |
| **✨ Zamonaviy SaaS Dizayn va Demo Stend PRs (`#2`, `#3`)** | **https://github.com/dcoderbaza-bot/p11-servis-mijoz-kabineti/pulls?q=is%3Apr+is%3Aclosed** |
| **✅ GitHub Actions CI/CD Avtomatik Testlar** | **https://github.com/dcoderbaza-bot/p11-servis-mijoz-kabineti/actions** |
| **🏷️ Rasmiy Demo Versiya Relizlari** | **https://github.com/dcoderbaza-bot/p11-servis-mijoz-kabineti/releases** |

---

## 🔐 1. 3-Rolli RBAC Arxitekturasi (`SuperAdmin`, `Usta`, `Mijoz`)

`v1.3.0` relizida kiberxavfsizlik talablariga muvofiq default login/parollar sayt interfeysidan olib tashlandi hamda **3 darajali RBAC** joriy etildi:

| Rol | Kirish doirasi va vakolatlar |
| :--- | :--- |
| **👑 SuperAdmin** | Boshqaruv markazi (`/api/admin/*`), yangi `USTA`/`MIJOZ` hisoblari yaratish, hisoblarni bloklash/faollashtirish, to‘liq xavfsizlik audit jurnali, Brute-Force qulflarini tozalash, Analitik Dashboard *(mijoz o‘rniga smeta tasdiqlay olmaydi — `403 SoD`)* |
| **🔧 Usta / Qabul** | Analitik Dashboard, barcha buyurtmalar, yangi qabul, `Smeta v1/v2` yuborish va ta’mir holatini boshqarish *(Admin paneliga — `403`, mijoz qaroriga — `403 SoD`)* |
| **👤 Mijoz** | `IDOR` himoyasi bilan faqat o‘z buyurtmasi, `Smeta v1 vs v2` solishtiruvi, **Tasdiqlash / Rad etish** va elektron kvitansiya |

---

## 📊 2. Analitik Dashboard va Kiberxavfsizlik (`v1.2.0`)

### Yuqori axborotli Analitik Dashboard
- **Usta Dashboardi:** Tasdiqlangan tushum (`so'm`), kutilayotgan smetalar hajmi (`pipeline`), smeta tasdiqlanish konversiyasi (`%`), o‘rtacha `SLA` ta’mir vaqti (`soat`), ehtiyot qism va ish haqi nisbati, qurilma turlari ulushi, ustalar yuklamasi hamda shoshilinch navbat.
- **Mijoz Kabineti:** Buyurtma tayyorlik ko‘rsatkichi (`%`), yonma-yon `v1 -> v2` narx/muddat farqi (`+Δ so'm`, `+Δ soat`) va bir bosishda qaror qabul qilish paneli.

### 🛡️ 6 Qatlamli Kiberxavfsizlik Arxitekturasi (`src/security/securityPolicy.js`)
1. **Salted SHA-256 + Constant-Time Check:** Parollar ochiq matnda saqlanmaydi; vaqt hujumlaridan (`timing attack`) himoyalangan xesh tekshiruvi ishlaydi.
2. **HMAC-SHA256 Token + `HttpOnly; SameSite=Strict` Cookie:** Imzolangan sessiya tokenlari va `logout` da darhol bekor qilish (`JTI revocation`).
3. **RBAC va Majburiyatlar Taqsimoti (`Separation of Duties`):** Usta mijoz o‘rniga smetani tasdiqlay olmaydi (`403 ERR_FORBIDDEN_SOD`); mijoz yangi smeta kirita olmaydi (`403 ERR_FORBIDDEN_ROLE`).
4. **IDOR Himoyasi:** Mijoz boshqa buyurtma manziliga (`/api/orders/ORD-102`) murojaat qilsa `403 ERR_FORBIDDEN_IDOR` bilan bloklanadi.
5. **Brute-Force Qalqoni va Rate-Limit:** Ketma-ket `5` marta xato parol kiritilsa `60` soniyaga `429 ERR_TOO_MANY_ATTEMPTS` blokirovkasi va IP bo‘yicha `120 req/min` cheklov ishlaydi.
6. **Strict CSP (`script-src 'self'`) + XSS & Prototype Pollution Filtri:** Inline JavaScript (`onclick`) butunlay yo‘qotilgan, barcha foydalanuvchi matnlari `escapeHtml` orqali tozalanadi va `runtime-db.json` fayliga tashqi statik kirish yopilgan.

---

## 📌 3. Asosiy Biznes Qoidasi (`BR-P11: Smeta versiyasi roziligi qoidasi`)

- **Qabul mezoni (`APPROVE`):** Mijoz amaldagi so‘nggi smetani (`Smeta v2 — 1 650 000 so'm`) tasdiqlasa, avvalgi `Smeta v1` arxivlanadi (`SUPERSEDED`) va buyurtma `IN_PROGRESS` holatiga o‘tadi.
- **Rad etish va `409 Conflict` himoyasi (`REJECT`):**
  1. Mijoz `Smeta v2` ni sabab bilan rad etsa, qo‘shimcha xarajat to‘xtatiladi (`ESTIMATE_REJECTED`) hamda **`CONTINUE_V1`** (*avvalgi tasdiqlangan `1 200 000 so'm`lik smetada davom etish*) yoki **`CANCEL_AND_PICKUP`** tanlovi beriladi.
  2. Tasdiqlanmagan smeta ustida ustaning holatni `IN_PROGRESS`/`COMPLETED` ga o‘tkazish urinishi `409 Conflict` (`ERR_UNAPPROVED_ESTIMATE`) bilan bloklanadi.

---

## 🏗️ 4. Tizim Arxitekturasi va Interfeys Sxemalari (`docs/`)

### Komponentlar va ma’lumot oqimi diagrammasi (`A09`)
![Komponentlar diagrammasi](./docs/architecture.svg)

### Interfeys sxemalari va foydalanuvchi oqimi (`A10`)
![Interfeys sxemalari](./docs/wireframes.svg)

### CI/CD konveyeri va avvalgi versiyaga qaytish (Rollback) modeli (`A14`)
![CI/CD konveyeri](./docs/ci-cd-pipeline.svg)

---

## 🔌 5. REST API Backend Manzillari (`backend/server.js`)

| Metod | Manzil (Endpoint) | Himoya | Vazifasi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Brute-Force `5/60s` | Login va parolni tekshirish, HMAC token berish |
| `POST` | `/api/auth/logout` | Token / Cookie | Sessiyani bekor qilish (`JTI revocation`) |
| `GET/POST` | `/api/admin/users` | Faqat `SUPERADMIN` | Hisoblar ro‘yxati (`salt/hash` yashirin) va yangi `USTA/MIJOZ` yaratish |
| `POST` | `/api/admin/users/:login/toggle` | Faqat `SUPERADMIN` | Hisobni bloklash (`403 ERR_ACCOUNT_DISABLED`) yoki faollashtirish |
| `POST` | `/api/admin/unlock` | Faqat `SUPERADMIN` | Barcha Brute-Force va IP Rate-Limit qulflarini tozalash |
| `GET` | `/api/security/audit` | `SUPERADMIN` / `USTA` / `MIJOZ` | Faol kiberhimoya qatlamlari va xavfsizlik jurnali |
| `GET` | `/api/orders?q=...` | Auth + `IDOR` filtri | Ruxsat etilgan buyurtmalar va `v1 vs v2` farqi |
| `POST` | `/api/orders` | Faqat `USTA` | Yangi qurilmani ro‘yxatga olish |
| `POST` | `/api/orders/:id/estimates` | Faqat `USTA` | `Smeta v1` yoki `Smeta v2` yuborish |
| `POST` | `/api/orders/:id/decision` | Faqat `MIJOZ` (`IDOR`) | Mijoz qarori (`APPROVE` / `REJECT` + sabab) |
| `POST` | `/api/orders/:id/followup` | Faqat `MIJOZ` (`IDOR`) | `CONTINUE_V1` yoki `CANCEL_AND_PICKUP` |
| `POST` | `/api/orders/:id/status` | Faqat `USTA` + `BR-P11` | Ta’mir holatini yangilash (tasdiqsiz bo‘lsa `409`) |

---

## 🚀 6. Lokal Ishga Tushirish va Avtomatlashtirilgan Testlar (`12/12`)

```bash
git clone https://github.com/dcoderbaza-bot/p11-servis-mijoz-kabineti.git
cd p11-servis-mijoz-kabineti

npm run lint:check      # 10 ta JS modul va 2 ta HTML sahifa sintaksisi
npm test                # 12 ta avtomatik test (4 domen + 3 API/Vercel + 5 kiberxavfsizlik)
npm start               # Lokal Full-Stack REST API server (http://localhost:3000)
```
