#!/bin/bash
# Okur'u başlatır (macOS): önce kontrol, sonra sunucu, sonra tarayıcı. Pencereyi kapatınca Okur kapanır.
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python bulunamadı. python.org/downloads adresinden Python 3.9 ya da yenisini kur, sonra bunu yeniden aç."
  read -r -p "Kapatmak için Enter'a bas. " _; exit 1
fi
python3 kontrol.py
if [ $? -ne 0 ]; then
  read -r -p "Kapatmak için Enter'a bas. " _; exit 1
fi
(sleep 2; open "http://127.0.0.1:8770") &
echo "Okur açılıyor: http://127.0.0.1:8770 (kapatmak için bu pencereyi kapat)"
python3 ui/sunucu.py
