const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// Healthcheck port (optional)
app.get('/', (req, res) => res.send('Node.js WebSocket Server ishlayapti.'));

// REST endpoint: Google rejim uchun real-vaqt tarjima
// Frontend matnni yuboradi, server Google Translate orqali 3 tilga tarjima qilib qaytaradi
app.post('/translate', async (req, res) => {
    const { text, sourceLang } = req.body;
    if (!text) return res.json({ uz: '', ru: '', en: '' });

    // Qaysi tillarga tarjima kerak
    const langMap = {
        'uz': ['ru', 'en'],
        'ru': ['uz', 'en'],
        'en': ['uz', 'ru'],
    };
    const src = sourceLang || 'uz';
    const targets = langMap[src] || ['ru', 'en'];
    
    const result = { uz: '', ru: '', en: '' };
    result[src] = text;

    try {
        // Google Translate bepul API orqali tarjima
        const translateOne = async (text, sl, tl) => {
            const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
            const resp = await fetch(url);
            const data = await resp.json();
            return data[0].map(s => s[0]).join('');
        };
        
        const promises = targets.map(async (tl) => {
            result[tl] = await translateOne(text, src, tl);
        });
        await Promise.all(promises);
    } catch (err) {
        console.error("Tarjima xatolik:", err.message);
    }
    
    res.json(result);
});

const server = http.createServer(app);

// Node.js dagi WebSocket mijozi
const wss = new WebSocket.Server({ server });

// Python AI Servisining manzili
const AI_SERVICE_URL = "ws://localhost:8000";

wss.on('connection', (clientWs) => {
    console.log("🟢 Frontend ulandi.");

    // Har bir frontend foydalanuvchi uchun Python xizmatiga yangi ulanish
    const aiWs = new WebSocket(AI_SERVICE_URL);

    aiWs.on('open', () => {
        console.log("🚀 Python AI xizmatiga ulanish muvaffaqiyatli.");
    });

    aiWs.on('message', (data) => {
        // Pythondan kelgan javobni (masalan: {"text": "salom..."}) frontendga yuborish
        if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(data.toString());
        }
    });

    aiWs.on('error', (err) => {
        console.error("❌ AI xizmati bilan xatolik:", err.message);
    });

    clientWs.on('message', (message, isBinary) => {
        // Frontenddan kelgan ma'lumotlarni (Audio Data yoki JSON sozlamalar) stream sifatida Pythonga propusk qilish
        if (aiWs.readyState === WebSocket.OPEN) {
            aiWs.send(message, { binary: isBinary });
        }
    });

    clientWs.on('close', () => {
        console.log("🔴 Frontend uzildi.");
        if (aiWs.readyState === WebSocket.OPEN) {
            aiWs.close();
        }
    });
});

const PORT = 5000;
server.listen(PORT, () => {
    console.log(`Node.js Websocket Proxy server http://localhost:${PORT} portda ishga tushdi.`);
});
