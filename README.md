# OvozAI — 3 Tilli Jonli Subtitr Dasturi (Real-time Speech-to-Text + Translation)

Dastur ovozni real vaqtda eshitib, **3 tilda** (O'zbek, Rus, Ingliz) subtitr chiqaradi. Dastur 3 ta qismdan iborat.

## Loyiha Tuzilmasi

```
/Ovozli subtitr
│
├── /client (React JS Frontend)
│   ├── package.json
│   ├── vite.config.js
│   ├── index.html
│   └── /src
│       ├── main.jsx
│       ├── App.jsx
│       ├── App.css
│       └── index.css
│
├── /server (Node.js API & WebSocket Server)
│   ├── package.json
│   └── server.js
│
└── /ai-service (Python AI Server)
    ├── requirements.txt
    └── server.py
```

---

## 🛠️ O'rnatish va Ishga Tushirish Bosqichlari

Ilovani to'liq ishga tushirish uchun 3 ta alohida terminal ochishingiz kerak bo'ladi.

### 1. Backend Serverni Yoqish (Node.js)

Birinchi terminalni oching va `/server` papkasiga kiring:
```bash
cd "server"
npm install
npm start
```
*Kutilgan natija:* `Node.js Websocket Proxy server http://localhost:5000 portda ishga tushdi.`

### 2. AI Xizmatini Yoqish (Python)

Ikkinchi terminalni oching va `/ai-service` papkasiga kiring. Python o'rnatilgan bo'lishi shart!

Kutubxonalarni o'rnatish:
```bash
cd "ai-service"
pip install -r requirements.txt
```

Serverni ishga tushirish:
```bash
python server.py
```
*Kutilgan natija:* AI modelini xotiraga yuklaydi va 8000 portda kutishni boshlaydi. (Birinchi marta internetdan model yuklab olishi sababli biroz vaqt olinishi mumkin)

### 3. Frontend Clientni Yoqish (React.js)

Uchinchi terminalni oching, `/client` papkasiga kiring:
```bash
cd "client"
npm install
npm run dev
```

*Kutilgan natija:* Vite server ishga tushadi, odatda `http://localhost:5173`. Brauzerni ushbu havolada oching!

---

## 🚀 Ishlatish

1.  Brauzer orqali ochganda sizdan mikrofondan foydalanishga ruxsat so'raladi, ruxsat bering.
2.  Sozlamalardan gapirish tilini tanlang (O'zbek, Ingliz yoki Rus).
3.  **Mikrofon tugmasini** bosing va gapiring.
4.  Real vaqt rejimida **3 tilda** (O'zbek, Rus, Ingliz) subtitrlar ekranda chiqadi.
5.  Gapirib bo'lgach, to'xtating va kerak bo'lsa **3 tilli .txt** formatda saqlang!

### Qanday ishlaydi?
- **Google rejim**: Brauzer orqali ovozni matnga o'giradi, keyin Node.js server Google Translate orqali 2 ta boshqa tilga tarjima qiladi.
- **Whisper rejim**: Python AI serveri ovozni matnga o'giradi, keyin `deep-translator` orqali 2 ta boshqa tilga tarjima qiladi.
