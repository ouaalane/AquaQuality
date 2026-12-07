"""Schémas explicatifs simples, dans les couleurs du rapport."""
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch,FancyArrowPatch

def create_diagrams():
    assets=Path(__file__).resolve().parent/'assets'
    plt.rcParams.update({'font.family':'DejaVu Sans','font.size':11})
    blue='#477fb9';dark='#173d64'
    def setup(height=4.8):
        f,ax=plt.subplots(figsize=(10,height));ax.set(xlim=(0,1),ylim=(0,1));ax.axis('off');return f,ax
    def box(ax,x,y,w,h,title,detail='',fill='#f1f6fb'):
        ax.add_patch(FancyBboxPatch((x,y),w,h,boxstyle='round,pad=.012',fc=fill,ec=blue,lw=1.3))
        ax.text(x+w/2,y+h*(.67 if detail else .5),title,ha='center',va='center',color=dark,weight='bold',fontsize=11)
        if detail:ax.text(x+w/2,y+h*.29,detail,ha='center',va='center',color=dark,fontsize=10)
    def arrow(ax,a,b):ax.add_patch(FancyArrowPatch(a,b,arrowstyle='-|>',mutation_scale=15,color='#59636c',lw=1.4))
    def save(f,name):f.savefig(assets/name,dpi=200,bbox_inches='tight',facecolor='white');plt.close(f)
    f,ax=setup(5.2)
    box(ax,.1,.79,.8,.16,'1. Couche de perception','Capteurs : mesurer les caractéristiques de l’eau')
    box(ax,.1,.55,.8,.16,'2. Couche d’edge computing — ESP32','Logique floue : décision   |   Random Forest : prévision',fill='#e4f1f5')
    box(ax,.1,.31,.8,.16,'3. Couche réseau','Wi-Fi + Internet + MQTT : transmettre les informations')
    box(ax,.1,.07,.8,.16,'4. Couche application','Serveur + base de données + page web : conserver et afficher')
    for y in [.79,.55,.31]:arrow(ax,(.5,y),(.5,y-.065))
    save(f,'layers-simple.png')
    f,ax=setup(5.3)
    box(ax,.02,.38,.23,.27,'Capteurs','pH · température · TDS\nturbidité · niveau')
    box(ax,.39,.40,.24,.23,'ESP32 — edge','Logique floue\nRandom Forest')
    box(ax,.77,.69,.21,.19,'Écran LCD','Afficher sur place')
    box(ax,.77,.39,.21,.19,'LED + buzzer','Signaler une alarme')
    box(ax,.77,.09,.21,.19,'microSD','Conserver les données')
    arrow(ax,(.25,.515),(.38,.515))
    for y in [.785,.485,.185]:arrow(ax,(.63,.515),(.755,y))
    ax.text(.51,.24,'Connexion Wi-Fi vers le serveur',ha='center',color=dark,fontsize=11)
    save(f,'hardware-simple.png')
    f,ax=setup(4.2)
    box(ax,.02,.64,.23,.23,'ESP32','Envoie les mesures')
    box(ax,.38,.64,.24,.23,'Wi-Fi / Internet','Relie les équipements')
    box(ax,.76,.64,.22,.23,'MQTT','Mosquitto')
    box(ax,.76,.12,.22,.23,'Serveur','Reçoit et conserve')
    box(ax,.38,.12,.24,.23,'Page web','Présente les résultats')
    box(ax,.02,.12,.23,.23,'Utilisateur','Consulte les valeurs')
    arrow(ax,(.25,.755),(.365,.755));arrow(ax,(.62,.755),(.745,.755));arrow(ax,(.87,.64),(.87,.365));arrow(ax,(.76,.235),(.635,.235));arrow(ax,(.38,.235),(.265,.235))
    save(f,'network-simple.png')
    f,ax=setup(5.0)
    for y,title,detail in [(.75,'1. Lire les capteurs','Récupérer les mesures de l’eau'),(.43,'2. Traiter sur l’ESP32 — edge computing','Logique floue : décision   |   Random Forest : prévision'),(.11,'3. Informer et conserver','LCD + alarme éventuelle + mémoire + réseau')]:box(ax,.13,y,.74,.21,title,detail)
    arrow(ax,(.5,.75),(.5,.655));arrow(ax,(.5,.43),(.5,.335));save(f,'workflow-simple.png')

if __name__=='__main__':create_diagrams()
