"""Copies intactes des illustrations fournies ; WebP converti en PNG pour Word."""
from pathlib import Path
import json,shutil,hashlib
from PIL import Image
ROOT=Path(__file__).resolve().parent
DOWNLOADS=Path(r'C:\Users\acer\Downloads')
MAPPING=[('qEo6tAnt','component-esp32.jpg','ESP32'),('RC4JFCz-','component-ph.jpg','Sonde pH et interface'),('JTkZPJ0','component-ds18b20.jpg','DS18B20'),('5deb1kF_','component-tds.jpg','TDS'),('xTSZLoSL','component-turbidity.jpg','Turbidité'),('Ls-J5jfW','component-lcd.jpg','LCD 1602'),('module-de-lecteur-carte-micro-sd-pour-arduino','component-sd.png','Lecteur microSD'),('module-buzzer-passif-pour-arduino','component-buzzer.jpg','Buzzer passif')]
records=[]
for prefix,target,label in MAPPING:
    candidates=sorted(p for p in DOWNLOADS.glob(prefix+'*') if p.suffix.lower() in ['.jpg','.webp'])
    source=next(p for p in candidates if not p.stem.endswith(' (1)'))
    dest=ROOT/'assets'/target
    if source.suffix.lower()=='.webp':Image.open(source).convert('RGB').save(dest)
    else:shutil.copyfile(source,dest)
    records.append({'file':source.name,'used_as':target,'component':label,'sha256':hashlib.sha256(source.read_bytes()).hexdigest()})
    for duplicate in candidates:
        if duplicate!=source:records.append({'file':duplicate.name,'component':label,'use':'second supplied image of same component; not repeated in the report','sha256':hashlib.sha256(duplicate.read_bytes()).hexdigest()})
(ROOT/'evidence/component-sources.json').write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf-8')
print('Eight component illustrations prepared; duplicate temperature image omitted.')
