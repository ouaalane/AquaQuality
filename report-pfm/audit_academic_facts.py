"""Contrôles factuels ciblés du manuscrit contre les sources locales."""
from pathlib import Path
import json,re,hashlib,csv
ROOT=Path(__file__).resolve().parent
REPO=ROOT.parent
reg=json.loads((REPO/'models/registry.json').read_text())['models']
files=[REPO/'models/sd_card'/m['binary'] for m in reg]
assert len(reg)==20
assert sum(p.stat().st_size for p in files)==677200
assert all(p.stat().st_size==m['file_size'] for p,m in zip(files,reg))
assert sum(m['status']=='AVAILABLE' for m in reg)==6
sim_available=[]
for m in reg:
    report=REPO/'tools/ml/reports'/('model_'+m['model_id'].replace('/','_')+'.json')
    d=json.loads(report.read_text())
    if m['status']=='AVAILABLE' and d['source'].startswith('synthetic'):sim_available.append(m['model_id'])
assert len(sim_available)==3
cfg=(REPO/'firmware/AQuaQuality/config.h').read_text(encoding='utf-8')
for name,value in [('READING_INTERVAL_MS','10000UL'),('ALARM_OFF_AFTER_CALM_READINGS','3'),('FORECAST_TEST_INTERVAL_MS','120000UL')]:
    assert re.search(r'^#define\s+'+name+r'\s+'+value+r'\b',cfg,re.M),(name,value)
sensors=(REPO/'firmware/AQuaQuality/sensors.cpp').read_text(encoding='utf-8')
assert 'const int N = 21' in sensors and 'samples[N / 2]' in sensors
connection=(REPO/'firmware/AQuaQuality/connection.cpp').read_text(encoding='utf-8')
assert 'No TLS' in connection and 'return id >= 0' in connection
log=(REPO/'build/esp32-sd-forecast-check.log').read_text(encoding='utf-8',errors='replace')
for token in ['681 ms, 1445 B JSON','684 ms, 1454 B JSON','quality=9.7 severity=critical alarm=1','generated history','1535.65','21.12']:
    assert token in log,token
tds=json.loads((REPO/'tools/ml/reports/model_natural_freshwater_tds.json').read_text())
test=tds['test'];print('TDS metric container:',type(test).__name__)
text=(REPO/'tools/ml/reports/model_natural_freshwater_tds.md').read_text(encoding='utf-8')
assert '| 24 h | 19.9 | 43.84' in text and '| 72 h | 46.95 | 77.05' in text
sources=[REPO/'firmware/AQuaQuality'/n for n in ['config.h','sensors.cpp','fuzzy.cpp','assessment.cpp','alarm.h','profiles.cpp','forecast.cpp','connection.cpp','storage.cpp','timeutil.cpp']]+[REPO/'contracts/profiles.json',REPO/'models/registry.json',REPO/'build/esp32-sd-forecast-check.log',REPO/'docs/verification.md',REPO/'tools/ml/reports/source_audit.csv']
result={'models':20,'binary_total_bytes':677200,'available':6,'available_on_simulation':sim_available,'median_samples':21,'reading_interval_s':10,'hardware_demo_ms':[681,684],'sources':[{'path':str(p.relative_to(REPO)),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sources]}
(ROOT/'evidence/technical-audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print('Technical assertions verified against current code, model files and recorded logs.')
