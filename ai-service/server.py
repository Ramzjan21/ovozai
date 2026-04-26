import asyncio
import websockets
import json
import numpy as np
from faster_whisper import WhisperModel
from deep_translator import GoogleTranslator

# Model sozlamalari
# Tezlik uchun "base" yoki "tiny". Sifat uchun "large-v3", "large-v2" yoki "medium".
# Compute_type kompyuter xarakteristikasiga qarab int8 (protsessor) yoki float16 (videokarta) bo'lishi mumkin.
MODEL_SIZE = "medium"
print(f"[{MODEL_SIZE}] Whisper modelini xotiraga yuklash... (Ushbu model o'zbek tiliga ancha yaxshi. Birinchi marta 1.5 gb yuklaydi)")

# "device" orqali "cpu" yoki "cuda" ni tanlang. Katta tezlik uchun GPU ("cuda") tavsiya qilinadi.
model = WhisperModel(MODEL_SIZE, device="cpu", compute_type="int8")
print("Model muvaffaqiyatli yuklandi!")

# Tarjima tillari xaritasi: manba til -> qaysi tillarga tarjima qilish kerak
LANG_MAP = {
    "uz": {"name": "O'zbek", "targets": {"ru": "Русский", "en": "English"}},
    "ru": {"name": "Русский", "targets": {"uz": "O'zbek", "en": "English"}},
    "en": {"name": "English", "targets": {"uz": "O'zbek", "ru": "Русский"}},
}

def translate_text(text, source_lang, target_lang):
    """Matnni bir tildan boshqa tilga tarjima qilish"""
    try:
        translated = GoogleTranslator(source=source_lang, target=target_lang).translate(text)
        return translated or text
    except Exception as e:
        print(f"Tarjima xatolik ({source_lang}->{target_lang}): {e}")
        return ""

def get_all_translations(text, source_lang):
    """Matnni 3 tilga tarjima qilib qaytaradi (asl + 2 ta tarjima)"""
    result = {"uz": "", "ru": "", "en": ""}
    result[source_lang] = text
    
    lang_info = LANG_MAP.get(source_lang, LANG_MAP["uz"])
    for target_code in lang_info["targets"]:
        result[target_code] = translate_text(text, source_lang, target_code)
    
    return result


async def process_audio(websocket):
    print("🟢 Yangi mijoz ulandi. (Tarjima jarayoni boshlandi)")
    current_lang = "uz"  # default til
    
    try:
        async for message in websocket:
            # Type tekshirish
            if isinstance(message, str):
                # JSON sozlama (Til kabi konfiguratsiyalar kelsa)
                try:
                    data = json.loads(message)
                    if data.get("type") == "config":
                        current_lang = data.get("language", "uz")
                        print(f"Mijoz tili o'zgardi -> {current_lang}")
                except Exception as e:
                    print("JSON parsing xato:", e)
                continue
                
            # Asl audio oqimi (Float32 Array formatda keladi)
            audio_data = np.frombuffer(message, dtype=np.float32)
            
            # Matnga o'girish (transcribe)
            # - beam_size=5 yaxshi sifat uchun
            # - vad_threshold ni 0.7 qildik (juda sezgir bo'lmasligi, faqat odam ovoziga ishlashi uchun)
            segments, info = model.transcribe(
                audio_data, 
                beam_size=5, 
                language=current_lang,
                vad_filter=True,
                vad_parameters=dict(min_silence_duration_ms=500, threshold=0.7),
                condition_on_previous_text=False # O'tgan gapiga qarab yangi gap to'qishni o'chiradi
            )
            
            text_result = ""
            for segment in segments:
                # Agar gap emasligi aniqroq bo'lsa (no_speech_prob yuqori) Yoki model ikkilanayotgan bo'lsa (avg_logprob past), uni shovqin deb bilib o'tkazib yuboramiz.
                if segment.no_speech_prob < 0.5 and segment.avg_logprob > -1.0:
                    text_result += segment.text + " "
                
            text_result = text_result.strip()
            # Agar haqiqiy matn bo'lsa, mijozga json formatida qaytaramiz
            if text_result:
                print(f"Tarjima: {text_result}")
                # 3 tilga tarjima qilish
                translations = get_all_translations(text_result, current_lang)
                response = {
                    "text": text_result,
                    "uz": translations["uz"],
                    "ru": translations["ru"],
                    "en": translations["en"],
                    "language": info.language
                }
                await websocket.send(json.dumps(response))
                
    except websockets.exceptions.ConnectionClosed:
        print("🔴 Mijoz bilan aloqa uzildi.")
    except Exception as e:
        print("❌ Kutilmagan xatolik yuz berdi:", e)


async def main():
    # WebSocket Serverini 8000 portida ishga tushirish
    print("🚀 Python AI WebSocket xizmati 'ws://localhost:8000' manzilida ishlashni boshladi!")
    async with websockets.serve(process_audio, "localhost", 8000):
        # Server cheksiz ishlab turishi uchun Future() kutish
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
