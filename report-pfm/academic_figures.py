"""Figures techniques dérivées du code ; aucune photographie de composant inventée."""
from pathlib import Path
import json
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import FancyBboxPatch,FancyArrowPatch
ROOT=Path(__file__).resolve().parent

def make_figures():
    out=ROOT/'assets';dark='#173d64';blue='#336faf'
    plt.rcParams.update({'font.family':'DejaVu Sans','font.size':11})
    def box(ax,x,y,w,h,title,text='',fontsize=12):
        ax.add_patch(FancyBboxPatch((x,y),w,h,boxstyle='round,pad=.008',fc='#f2f6fb',ec='#477fb9',lw=1))
        ax.text(x+w/2,y+h*.74 if text else y+h*.5,title,ha='center',va='center',fontsize=fontsize,weight='bold',color=dark)
        if text:ax.text(x+w/2,y+h*.32,text,ha='center',va='center',fontsize=fontsize-1,color=dark)
    def arr(ax,a,b,label='',offset=.025):
        ax.add_patch(FancyArrowPatch(a,b,arrowstyle='-|>',mutation_scale=13,color='#3c6f92',lw=1.1))
        if label:ax.text((a[0]+b[0])/2,(a[1]+b[1])/2+offset,label,ha='center',va='bottom',fontsize=10,color=dark)
    def save(f,name):f.savefig(out/name,dpi=220,bbox_inches='tight',facecolor='white');plt.close(f)
    f,ax=plt.subplots(figsize=(10,7.4));ax.axis('off');ax.set(xlim=(0,1),ylim=(0,1))
    box(ax,.385,.245,.23,.69,'ESP32','ADC1 : 32 / 34 / 35 / 33\n\nOneWire : 16\n\nI²C : 21 / 22\n\nSPI : 18 / 19 / 23 / 5\n\nLED : 26 · buzzer : 25',13)
    left=[(.80,'pH + interface','AO → 1 kΩ → G32\nG32 → 1 kΩ → GND'),(.62,'TDS','AO → G34\nVCC selon module réel'),(.44,'Turbidité','AO → 10 kΩ → G35\nG35 → 20 kΩ → GND'),(.26,'Bande de niveau','S → G33\nVCC 3,3 V prévu')]
    for y,t,txt in left:box(ax,.015,y,.285,.13,t,txt);arr(ax,(.30,y+.065),(.377,y+.065))
    right=[(.80,'LCD 1602','SDA 21 / SCL 22\nAdaptation I²C requise'),(.62,'microSD SPI','SCK18 · MISO19\nMOSI23 · CS5'),(.44,'DS18B20','DQ16 ; rappel 4,7 kΩ\nDQ vers 3,3 V'),(.26,'LED / buzzer','G26 → 220–330 Ω → LED\nBuzzer passif : G25')]
    for y,t,txt in right:box(ax,.70,y,.285,.13,t,txt);arr(ax,(.623,y+.065),(.692,y+.065))
    box(ax,.015,.025,.97,.16,'Alimentation et référence commune','ESP32 : USB/VIN ; LCD et module SD régulé : 5 V prévu ; DS18B20 : 3,3 V prévu.\nToutes les masses communes. VCC pH/TDS/turbidité : référence réelle à confirmer.\nEntrées ESP32 ≤ 3,3 V ; mesurer les rapports et les tensions avant mise sous tension.',12)
    save(f,'wiring-academic.png')
    f,ax=plt.subplots(figsize=(9,3.2));x=np.linspace(4.5,10.5,700)
    low=np.clip((6.8-x)/.8,0,1);high=np.clip((x-8.2)/.8,0,1);mid=1-low-high
    for y,ls,c,label in [(low,'-','#b46824','Faible (défavorable)'),(mid,'--','#2c8773','Intermédiaire (acceptable)'),(high,':','#a83945','Élevé (défavorable)')]:ax.plot(x,y,color=c,linestyle=ls,lw=2,label=label)
    ax.set(xlabel='pH',ylabel='Degré d’appartenance',ylim=(-.04,1.07),xticks=[5,6,6.8,7.5,8.2,9,10]);ax.grid(alpha=.16);ax.legend(frameon=False,loc='lower center',ncol=3,fontsize=9);f.tight_layout();save(f,'membership-actual.png')
    f,ax=plt.subplots(figsize=(10,3.1));ax.axis('off');ax.set(xlim=(0,1),ylim=(0,1))
    steps=[('Historique','72 h valides'),('Random Forest','Valeurs futures'),('Seuils du profil','Modèles autorisés'),('Premier écart','Échéance + cause')]
    for i,(title,detail) in enumerate(steps):
        x=.02+i*.25;box(ax,x,.31,.21,.39,title,detail,12)
        if i<3:arr(ax,(x+.21,.505),(x+.245,.505))
    ax.text(.5,.06,'L’avertissement futur reste distinct de l’alarme sur la mesure actuelle.',ha='center',fontsize=11,color=dark);save(f,'predictive-chain.png')
    f,ax=plt.subplots(figsize=(10,5.6));ax.axis('off');ax.set(xlim=(0,1),ylim=(0,1))
    xs=[.10,.37,.64,.90];names=['ESP32','Broker MQTT','Backend','MongoDB']
    for x,name in zip(xs,names):
        box(ax,x-.085,.87,.17,.09,name,fontsize=12);ax.plot([x,x],[.08,.86],'--',color='#999999',lw=1)
    arr(ax,(xs[0],.77),(xs[1],.77),'PUBLISH QoS 1')
    ax.text(xs[0],.67,'Accepté par\nle client',ha='center',fontsize=10,color=dark)
    arr(ax,(xs[1],.62),(xs[0],.62),'PUBACK broker')
    arr(ax,(xs[1],.48),(xs[2],.48),'Message distribué')
    arr(ax,(xs[2],.35),(xs[3],.35),'Insertion journalisée')
    arr(ax,(xs[3],.21),(xs[2],.21),'Confirmation MongoDB')
    ax.text(.5,.025,'Aucune confirmation applicative MongoDB → ESP32 ; ordre réseau illustratif.',ha='center',fontsize=11,color=dark);save(f,'mqtt-sequence.png')
    report=json.loads((ROOT.parent/'tools/ml/reports/model_natural_freshwater_tds.json').read_text())
    # Read the recorded markdown table for the persistence baseline, which is not in every JSON revision.
    f,ax=plt.subplots(figsize=(9,3.2));h=[1,6,24,72,168]
    ax.plot(h,[2.146,8.212,19.9,46.95,81.2],'o-',label='Random Forest',color=blue)
    ax.plot(h,[2.204,9.823,22.54,40.64,60.01],'s--',label='Persistance',color='#b05c32')
    ax.set(xlabel='Horizon (h)',ylabel='MAE TDS (ppm)',xticks=h);ax.grid(alpha=.2);ax.legend(frameon=False);f.tight_layout();save(f,'tds-mae.png')

if __name__=='__main__':make_figures()
