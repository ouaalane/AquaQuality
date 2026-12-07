"""Build the report PDF and editable DOCX using only installed Python packages."""
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED
import copy, hashlib, json, re, shutil, math
import xml.etree.ElementTree as ET
import cv2
import numpy as np
from PIL import Image as PILImage, ImageOps
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch, FancyArrowPatch
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, Table, TableStyle, Image, Spacer
from reportlab.lib.enums import TA_JUSTIFY, TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from academic_content import PARTS as PAGES

ROOT=Path(__file__).resolve().parent
ASSETS=ROOT/'assets'
DOWNLOADS=Path(r'C:\Users\acer\Downloads')
BLUE='#477fb9'; DARK='#173d64'; GRAY='#59636c'
W,H=A4; LEFT=65; RIGHT=58; WIDTH=W-LEFT-RIGHT
for n,f in [('TNR','times.ttf'),('TNR-Bold','timesbd.ttf'),('TNR-Italic','timesi.ttf'),('TNR-BoldItalic','timesbi.ttf')]:
    pdfmetrics.registerFont(TTFont(n,str(Path(r'C:\Windows\Fonts')/f)))
pdfmetrics.registerFontFamily('TNR',normal='TNR',bold='TNR-Bold',italic='TNR-Italic',boldItalic='TNR-BoldItalic')

def prepare_assets():
    ASSETS.mkdir(exist_ok=True)
    mappings={
        'university-logo.jpg':'images (14).jpg',
        'logo.jpg':'bdde3b5f-a4e7-41f8-a84b-28b4f17bb501.jpg',
        'prototype.jpg':'WhatsApp Image 2026-12-05 at 19.30.16.jpeg',
        'dashboard-overview.jpg':'WhatsApp Image 2026-12-06 at 02.35.21.jpeg',
        'dashboard-history.jpg':'WhatsApp Image 2026-12-06 at 02.35.21 (2).jpeg',
        'dashboard-forecast.jpg':'WhatsApp Image 2026-12-06 at 02.35.21 (3).jpeg',
        'dashboard-settings.jpg':'WhatsApp Image 2026-12-06 at 02.35.21 (1).jpeg',
        'dashboard-measurements.jpg':'WhatsApp Image 2026-12-06 at 02.35.21 (4).jpeg'}
    manifest=[]
    for target,source in mappings.items():
        path=DOWNLOADS/source
        im=ImageOps.exif_transpose(PILImage.open(path)).convert('RGB')
        if target.startswith('dashboard'):
            # Remove browser chrome, taskbar and the floating screen-recording toolbar.
            # Preserve the page's DEMO banner and its application header.
            iw,ih=im.size
            im=im.crop((0,round(ih*.088),iw,round(ih*.875)))
        im.save(ASSETS/target,quality=95)
        manifest.append({'file':source,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'used_as':target})
    source=ROOT.parent/'build'/'ph-divider-wiring.png'
    shutil.copyfile(source,ASSETS/'ph-divider.png')
    video=DOWNLOADS/'WhatsApp Video 2026-12-05 at 19.30.15.mp4'
    cap=cv2.VideoCapture(str(video)); cap.set(cv2.CAP_PROP_POS_FRAMES,20)
    ok,frame=cap.read()
    if ok: cv2.imwrite(str(ASSETS/'prototype-video.jpg'),frame)
    duration=cap.get(cv2.CAP_PROP_FRAME_COUNT)/cap.get(cv2.CAP_PROP_FPS); cap.release()
    manifest.append({'file':video.name,'sha256':hashlib.sha256(video.read_bytes()).hexdigest(),'duration_s':duration})
    for path in [DOWNLOADS/'41598_2026_Article_37287.pdf',next(DOWNLOADS.glob('PFE-Rapport*39-1.pdf'))]:
        manifest.append({'file':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'use':'reference, not reproduced'})
    (ROOT/'evidence'/'sources.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    plt.rcParams.update({'font.family':'DejaVu Sans','font.size':10,'axes.spines.top':False,'axes.spines.right':False})
    def box(ax,x,y,w,hh,text):
        ax.add_patch(FancyBboxPatch((x,y),w,hh,boxstyle='round,pad=.012',fc='#f1f6fb',ec=BLUE,lw=1.2))
        ax.text(x+w/2,y+hh/2,text,ha='center',va='center',color=DARK,fontsize=10)
    def arrow(ax,a,b): ax.add_patch(FancyArrowPatch(a,b,arrowstyle='-|>',mutation_scale=13,color=GRAY,lw=1.2))
    f,ax=plt.subplots(figsize=(10,5.1)); ax.set(xlim=(0,1),ylim=(0,1)); ax.axis('off')
    box(ax,.02,.38,.19,.27,'Capteurs\npH · TDS\nTempérature\nTurbidité · Niveau')
    box(ax,.31,.38,.29,.27,'ESP32\nAcquisition + Mamdani\nPrévision Random Forest')
    box(ax,.34,.04,.23,.19,'microSD\nMesures + modèles')
    box(ax,.34,.79,.23,.17,'LCD · LED · buzzer\nDécision locale')
    box(ax,.72,.38,.26,.27,'MQTT → serveur\nNode.js + MongoDB')
    box(ax,.73,.04,.24,.19,'Interface web\nREST + MQTT')
    arrow(ax,(.215,.515),(.30,.515)); arrow(ax,(.60,.515),(.71,.515)); arrow(ax,(.455,.38),(.455,.24)); arrow(ax,(.455,.65),(.455,.78)); arrow(ax,(.85,.38),(.85,.24))
    ax.text(.66,.56,'Réseau',fontsize=8,ha='center',color=GRAY)
    f.savefig(ASSETS/'architecture.png',dpi=200,bbox_inches='tight',facecolor='white'); plt.close(f)
    data=json.loads((ROOT.parent/'contracts'/'profiles.json').read_text(encoding='utf-8'))
    terms=data['profiles'][0]['inputs']['ph']['terms']; x=np.linspace(4,11,600)
    def trap(x,a,b,c,d):
        if a is None: return np.where(x<=c,1,np.where(x<d,(d-x)/(d-c),0))
        if d is None: return np.where(x>=b,1,np.where(x>a,(x-a)/(b-a),0))
        return np.maximum(0,np.minimum(np.minimum((x-a)/(b-a),1),(d-x)/(d-c)))
    f,ax=plt.subplots(figsize=(9,3.0))
    for term,col,label in zip(terms,['#ae5761',BLUE,'#138a80'],['Faible','Optimal','Élevé']): ax.plot(x,trap(x,*term['mf']),label=label,color=col,lw=2)
    ax.set(xlabel='pH',ylabel='Degré d’appartenance',ylim=(-.04,1.08),xlim=(4,11)); ax.grid(alpha=.15); ax.legend(loc='lower center',ncol=3,frameon=False)
    f.tight_layout(); f.savefig(ASSETS/'memberships.png',dpi=190); plt.close(f)
    f,ax=plt.subplots(figsize=(10,4.6)); ax.axis('off'); ax.set(xlim=(0,1),ylim=(0,1))
    box(ax,.02,.6,.26,.24,'Données externes\nmesurées ou simulées'); box(ax,.37,.6,.26,.24,'Ordinateur\nEntraînement Python'); box(ax,.72,.6,.26,.24,'Export binaire\nModèles + manifeste')
    box(ax,.72,.1,.26,.24,'microSD → ESP32\nLecture arbre par arbre'); box(ax,.37,.1,.26,.24,'72 h d’historique\n21 caractéristiques'); box(ax,.02,.1,.26,.24,'Prévisions numériques\nStatut + origine')
    for a,b in [((.28,.72),(.36,.72)),((.63,.72),(.71,.72)),((.85,.6),(.85,.35)),((.72,.22),(.64,.22)),((.37,.22),(.29,.22))]: arrow(ax,a,b)
    ax.text(.5,.46,'Le serveur reçoit les résultats ; il ne prédit pas.',ha='center',color=GRAY,fontsize=10)
    f.savefig(ASSETS/'forecast-pipeline.png',dpi=200,bbox_inches='tight',facecolor='white'); plt.close(f)
    f,ax=plt.subplots(figsize=(9,3.5)); horizons=[1,6,24,72,168]
    ax.plot(horizons,[2.146,8.212,19.90,46.95,81.20],'o-',color=BLUE,label='Random Forest')
    ax.plot(horizons,[2.204,9.823,22.54,40.64,60.01],'s--',color='#ad6352',label='Persistance')
    ax.set(xlabel='Horizon (heures)',ylabel='MAE TDS (ppm)',xticks=horizons); ax.legend(frameon=False); ax.grid(alpha=.2)
    f.tight_layout(); f.savefig(ASSETS/'tds-mae.png',dpi=200); plt.close(f)

def roman(n):
    s=''
    for v,r in [(10,'x'),(9,'ix'),(5,'v'),(4,'iv'),(1,'i')]:
        while n>=v:s+=r;n-=v
    return s
def label(i): return roman(i-1) if i<8 else str(i-7)
def plain(t): return re.sub('<[^>]+>','',t)
def style(size=12):
    return ParagraphStyle('Body',fontName='TNR',fontSize=size,leading=size*1.38,alignment=TA_JUSTIFY,spaceAfter=9,firstLineIndent=16,textColor=colors.HexColor('#171717'),allowWidows=0,allowOrphans=0)
def para(text,size=12,kind='p'):
    s=style(size)
    if kind=='h':s.fontName='TNR-Bold';s.fontSize=size+.3;s.leading=size*1.4;s.alignment=TA_LEFT;s.firstLineIndent=0;s.spaceBefore=9;s.spaceAfter=7
    if kind=='note':s.fontName='TNR-Italic';s.fontSize=size-1;s.leading=(size-1)*1.3;s.firstLineIndent=0;s.textColor=colors.HexColor(GRAY);s.spaceBefore=5
    if kind=='eq':s.fontName='TNR';s.fontSize=size-.8;s.leading=size*1.4;s.alignment=TA_CENTER;s.firstLineIndent=0;s.spaceBefore=5;s.spaceAfter=9
    if kind=='caption':s.fontName='TNR-Bold';s.fontSize=9.5;s.leading=12;s.alignment=TA_CENTER;s.firstLineIndent=0;s.spaceAfter=10;s.spaceBefore=4
    return Paragraph(text,s)

def resolved_items(page_no,page):
    items=page['items']
    if page['kind']=='toc':
        items=[]
        for i,pp in enumerate(PAGES,1):
            if i<8:continue
            section=pp['kind']=='chapter' or i in [8,31,32,33,34,35]
            text=pp['title']
            if pp['kind']=='chapter': text=pp['chapter']
            items.append(('tocrow',text,label(i),i,section))
        return items
    if page['kind']=='lists':
        items=[('h','Liste des figures')]
        for i,pp in enumerate(PAGES,1):
            for it in pp['items']:
                if it[0]=='fig':items.append(('listrow',it[2],label(i),i))
        items.append(('h','Liste des tableaux'))
        for i,pp in enumerate(PAGES,1):
            for it in pp['items']:
                if it[0]=='table' and it[1]:items.append(('listrow',it[1],label(i),i))
        return items
    return items

def flowables(page_no,page,size=12,figscale=1):
    fs=[]
    if page['kind']=='chapter':
        st=ParagraphStyle('Chapter',fontName='TNR-Bold',fontSize=22,leading=27,textColor=colors.HexColor(BLUE),spaceAfter=16)
        parts=page['chapter'].split(' — ')
        fs += [Paragraph(parts[0],st),Paragraph(parts[1],ParagraphStyle('Ch2',parent=st,fontSize=20,leading=24,spaceAfter=14))]
    title_style=ParagraphStyle('Title',fontName='TNR-Bold',fontSize=17 if page['kind']=='chapter' else 20,leading=25,alignment=TA_LEFT if page['kind']=='chapter' else TA_CENTER,textColor=colors.HexColor('#172d45') if page['kind']=='chapter' else colors.black,spaceAfter=18)
    fs.append(Paragraph(page['title'],title_style))
    for it in resolved_items(page_no,page):
        kind=it[0]
        if kind in ['p','h','note','eq']:fs.append(para(it[1],size,kind))
        elif kind in ['tocrow','listrow']:
            _,txt,num,dest,*bold=it
            s=ParagraphStyle('TOC',fontName='TNR-Bold' if bold and bold[0] else 'TNR',fontSize=10.2 if page['kind']=='toc' else 9.5,leading=13.5,spaceAfter=0)
            t=Table([[Paragraph('<link href="#page%d">%s</link>'%(dest,escape(txt)),s),Paragraph(num,s)]],colWidths=[WIDTH-28,28])
            t.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),0),('TOPPADDING',(0,0),(-1,-1),2.2),('BOTTOMPADDING',(0,0),(-1,-1),2.2)]));fs.append(t)
        elif kind=='fig':
            path=ASSETS/it[1]; iw,ih=PILImage.open(path).size
            maxh=it[3]*figscale; scale=min(WIDTH/iw,maxh/ih)
            im=Image(str(path),width=iw*scale,height=ih*scale);im.hAlign='CENTER'
            fs += [Spacer(1,5),im,para(it[2],size,'caption')]
        elif kind=='table':
            _,caption,headers,rows,widths=it
            if caption:fs.append(para(caption,size,'caption'))
            widths=[v/sum(widths)*WIDTH for v in widths] if widths else [WIDTH/len(headers)]*len(headers)
            ss=ParagraphStyle('Cell',fontName='TNR',fontSize=10.2 if size>=11.5 else 9.8,leading=12.7)
            hs=ParagraphStyle('HeadCell',parent=ss,fontName='TNR-Bold',textColor=colors.HexColor(DARK))
            data=[[Paragraph(escape(v),hs) for v in headers]]+[[Paragraph(escape(str(v)),ss) for v in row] for row in rows]
            t=Table(data,colWidths=widths,repeatRows=1,hAlign='CENTER')
            t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#e9f0f8')),('GRID',(0,0),(-1,-1),.35,colors.HexColor('#bac8d7')),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),6),('RIGHTPADDING',(0,0),(-1,-1),6),('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#f8fafc')])]))
            if page_no==5:
                t.setStyle(TableStyle([('TOPPADDING',(0,0),(-1,-1),3),('BOTTOMPADDING',(0,0),(-1,-1),3)]))
            fs += [t,Spacer(1,11)]
    return fs

def cover(c):
    c.setStrokeColor(colors.HexColor(DARK));c.setLineWidth(1.1);c.rect(24,24,W-48,H-48)
    c.setStrokeColor(colors.HexColor(BLUE));c.setLineWidth(.5);c.rect(28,28,W-56,H-56)
    def centered(text,y,size=12,font='TNR-Bold',color='#111111'):
        c.setFont(font,size);c.setFillColor(colors.HexColor(color));c.drawCentredString(W/2,y,text)
    c.drawImage(str(ASSETS/'university-logo.jpg'),W/2-180,H-156,width=360,height=116,preserveAspectRatio=True,anchor='c')
    centered('Université Cadi Ayyad — Faculté des Sciences Semlalia, Marrakech',H-174,11)
    centered('Département / filière à renseigner',H-191,11,'TNR')
    c.setStrokeColor(colors.HexColor(BLUE));c.setLineWidth(2);c.line(54,H-204,W-54,H-204)
    centered('Mémoire de Projet de Fin de Module',H-236,17)
    centered('PFM',H-255,12,'TNR',DARK)
    c.drawImage(str(ASSETS/'logo.jpg'),W/2-43,H-351,width=86,height=86,preserveAspectRatio=True,anchor='c',mask='auto')
    centered('Intitulé',H-369,12)
    c.setStrokeColor(colors.HexColor(BLUE));c.setLineWidth(.8);c.roundRect(53,H-466,W-106,82,12,stroke=1,fill=0)
    centered('AQuaQuality',H-408,20,'TNR-Bold',DARK)
    centered('Conception et réalisation d’un système IoT',H-431,14)
    centered('de surveillance et de prévision de la qualité de l’eau',H-451,14)
    c.setFont('TNR-Bold',12);c.setFillColor(colors.black);c.drawString(66,H-492,'Réalisé par :')
    c.setFont('TNR',11)
    for j in range(6): c.drawString(81,H-516-j*21,f'Étudiant(e) {j+1} : ..................................................................')
    c.setFont('TNR-Bold',12);c.drawString(66,H-662,'Encadré par :')
    c.setFont('TNR',11);c.drawString(81,H-686,'Professeur : ......................................................................')
    centered('Année universitaire : à renseigner',76,11,'TNR')
    centered('Soutenance : date à renseigner',57,10,'TNR')

def build_pdf():
    path=ROOT/'AQuaQuality_Rapport_PFM.pdf'
    c=canvas.Canvas(str(path),pagesize=A4,pageCompression=1)
    c.setTitle('AQuaQuality — Mémoire de Projet de Fin de Module')
    c.setAuthor('Équipe AQuaQuality — six étudiants ; noms à renseigner')
    c.setSubject('Surveillance de l’eau par ESP32, logique floue et prévision Random Forest')
    audit=[]
    for i,page in enumerate(PAGES,1):
        c.bookmarkPage('page%d'%i)
        if i==1:cover(c);c.showPage();continue
        if page['kind']=='chapter' or i in [3,4,5,6,7,8,31,32,33,34,35]:c.addOutlineEntry(page['chapter'] if page['kind']=='chapter' else page['title'],'page%d'%i,0,False)
        c.setFillColor(colors.HexColor(DARK));c.setFont('TNR-Bold',10);c.drawString(LEFT,H-37,'AQuaQuality')
        c.setFillColor(colors.HexColor(GRAY));c.setFont('TNR',9)
        header=page['chapter'] or 'Mémoire de Projet de Fin de Module'
        if pdfmetrics.stringWidth(header,'TNR',9)>WIDTH-100:header=header.replace('Chapitre ','Ch. ')
        c.drawRightString(W-RIGHT,H-37,header)
        c.setStrokeColor(colors.HexColor('#b4c7db'));c.setLineWidth(.45);c.line(LEFT,H-46,W-RIGHT,H-46)
        c.setFont('TNR',10);c.setFillColor(colors.black);c.drawCentredString(W/2,31,label(i))
        maxheight=H-124
        chosen=None
        # Retain Times New Roman 12 pt wherever possible; compact only crowded figure pages.
        for size,figscale in [(12,1),(12,.88),(11.5,.88),(11.5,.78),(11,.78)]:
            fs=flowables(i,page,size,figscale)
            heights=[f.wrap(WIDTH,maxheight)[1]+f.getSpaceBefore()+f.getSpaceAfter() for f in fs]
            total=sum(heights)
            if total<=maxheight:chosen=(fs,heights,size,figscale,total);break
        if chosen is None:raise ValueError(f'Page {i} overflows: {total:.1f} > {maxheight:.1f}')
        fs,heights,size,figscale,total=chosen;y=H-68
        for f in fs:
            y-=f.getSpaceBefore(); fw,fh=f.wrap(WIDTH,maxheight);f.drawOn(c,LEFT+(WIDTH-fw)/2,y-fh);y-=fh+f.getSpaceAfter()
        audit.append({'page':i,'label':label(i),'title':page['title'],'font_size':size,'figure_scale':figscale,'content_height_pt':round(total,1),'bottom_pt':round(y,1)})
        c.showPage()
    c.save();(ROOT/'evidence'/'layout-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2),encoding='utf-8')
    return path

# Minimal standards-based OOXML writer. All paragraphs, tables and pictures remain editable.
def build_docx():
    NS={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships','wp':'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing','a':'http://schemas.openxmlformats.org/drawingml/2006/main','pic':'http://schemas.openxmlformats.org/drawingml/2006/picture'}
    for prefix,uri in NS.items():ET.register_namespace(prefix,uri)
    def el(tag,attrs=None,text=None):
        prefix,name=tag.split(':'); e=ET.Element('{%s}%s'%(NS[prefix],name),{'{%s}%s'%(NS[k.split(':')[0]],k.split(':')[1]):str(v) for k,v in (attrs or {}).items()})
        if text is not None:e.text=text
        return e
    doc=el('w:document');body=el('w:body');doc.append(body)
    def paragraph(text='',styleid=None,center=False,pagebreak=False):
        q=el('w:p');pr=el('w:pPr')
        if styleid:pr.append(el('w:pStyle',{'w:val':styleid}))
        if center:pr.append(el('w:jc',{'w:val':'center'}))
        if pagebreak:pr.append(el('w:pageBreakBefore'))
        q.append(pr)
        # Preserve bold runs, remove reportlab-only links without losing text.
        text=re.sub(r'<link[^>]*>(.*?)</link>',r'\1',text)
        for j,part in enumerate(re.split(r'<b>(.*?)</b>',text)):
            if not part:continue
            r=el('w:r')
            if j%2:rpr=el('w:rPr');rpr.append(el('w:b'));r.append(rpr)
            t=el('w:t',text=plain(part));t.set('{http://www.w3.org/XML/1998/namespace}space','preserve');r.append(t);q.append(r)
        return q
    media={}; rels=[]
    def section(footer=None,fmt=None,start=None):
        sect=el('w:sectPr')
        if footer:sect.append(el('w:footerReference',{'w:type':'default','r:id':footer}))
        sect.append(el('w:type',{'w:val':'nextPage'}))
        sect.append(el('w:pgSz',{'w:w':'11906','w:h':'16838'}))
        sect.append(el('w:pgMar',{'w:top':'1100','w:right':'1160','w:bottom':'1100','w:left':'1300','w:header':'500','w:footer':'500'}))
        if fmt:sect.append(el('w:pgNumType',{'w:fmt':fmt,'w:start':str(start or 1)}))
        return sect
    def fieldpart(kind,instruction=None):
        r=el('w:r')
        if instruction:
            t=el('w:instrText',text=instruction);t.set('{http://www.w3.org/XML/1998/namespace}space','preserve');r.append(t)
        else:r.append(el('w:fldChar',{'w:fldCharType':kind}))
        return r
    def picture(file,widthpt,maxheight):
        iw,ih=PILImage.open(ASSETS/file).size;factor=min(widthpt/iw,maxheight/ih);cx=int(iw*factor*12700);cy=int(ih*factor*12700)
        if file not in media:
            idx=len(media)+1;media[file]=(f'rId{idx}',f'image{idx}{Path(file).suffix}');rels.append((f'rId{idx}','http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',f'media/{media[file][1]}'))
        rid,_=media[file]
        # DrawingML picture with explicit bounds; compatible with Word and LibreOffice.
        q=paragraph(center=True);r=el('w:r');q.append(r);drawing=el('w:drawing');r.append(drawing)
        inline=ET.SubElement(drawing,'{%s}inline'%NS['wp'],distT='0',distB='0',distL='0',distR='0')
        ET.SubElement(inline,'{%s}extent'%NS['wp'],cx=str(cx),cy=str(cy))
        ET.SubElement(inline,'{%s}docPr'%NS['wp'],id=str(len(media)),name=file)
        graphic=ET.SubElement(inline,'{%s}graphic'%NS['a']); gd=ET.SubElement(graphic,'{%s}graphicData'%NS['a'],uri=NS['pic'])
        pic=ET.SubElement(gd,'{%s}pic'%NS['pic']);nv=ET.SubElement(pic,'{%s}nvPicPr'%NS['pic']);ET.SubElement(nv,'{%s}cNvPr'%NS['pic'],id='0',name=file);ET.SubElement(nv,'{%s}cNvPicPr'%NS['pic'])
        bf=ET.SubElement(pic,'{%s}blipFill'%NS['pic']);ET.SubElement(bf,'{%s}blip'%NS['a'],{'{%s}embed'%NS['r']:rid});stretch=ET.SubElement(bf,'{%s}stretch'%NS['a']);ET.SubElement(stretch,'{%s}fillRect'%NS['a'])
        sp=ET.SubElement(pic,'{%s}spPr'%NS['pic']);xfrm=ET.SubElement(sp,'{%s}xfrm'%NS['a']);ET.SubElement(xfrm,'{%s}off'%NS['a'],x='0',y='0');ET.SubElement(xfrm,'{%s}ext'%NS['a'],cx=str(cx),cy=str(cy));geo=ET.SubElement(sp,'{%s}prstGeom'%NS['a'],prst='rect');ET.SubElement(geo,'{%s}avLst'%NS['a'])
        return q
    def wordtable(headers,rows):
        tab=el('w:tbl');pr=el('w:tblPr');pr.append(el('w:tblW',{'w:w':'0','w:type':'auto'}));borders=el('w:tblBorders')
        for side in ['top','left','bottom','right','insideH','insideV']:borders.append(el('w:'+side,{'w:val':'single','w:sz':'4','w:color':'BAC8D7'}))
        pr.append(borders);tab.append(pr)
        for ri,row in enumerate([headers]+rows):
            tr=el('w:tr');tab.append(tr)
            for text in row:
                tc=el('w:tc');tr.append(tc);tcp=el('w:tcPr')
                if ri==0:tcp.append(el('w:shd',{'w:fill':'E9F0F8'}))
                tc.append(tcp);tc.append(paragraph(str(text),'TableText'))
        return tab
    for i,page in enumerate(PAGES,1):
        if i==1:
            body.append(picture('university-logo.jpg',320,104))
            body.append(paragraph('Université Cadi Ayyad — Faculté des Sciences Semlalia, Marrakech','Institution',True))
            body.append(paragraph('Département / filière à renseigner',center=True))
            for txt in ['Mémoire de Projet de Fin de Module','PFM']:body.append(paragraph(txt,'Cover',True))
            body.append(picture('logo.jpg',80,80))
            for txt in ['AQuaQuality','Conception et réalisation d’un système IoT','de surveillance et de prévision de la qualité de l’eau']:body.append(paragraph(txt,'Cover',True))
            body.append(paragraph('Réalisé par :','Heading2'))
            for j in range(6):body.append(paragraph(f'Étudiant(e) {j+1} : ....................................................'))
            body.append(paragraph('Encadré par :','Heading2'));body.append(paragraph('Professeur : ....................................................'))
            body.append(paragraph('Année universitaire : à renseigner',center=True));body.append(paragraph('Soutenance : date à renseigner',center=True))
            body[-1].find('{%s}pPr'%NS['w']).append(section())
            continue
        if i==8:body.append(el('w:bookmarkStart',{'w:id':'100','w:name':'MainContent'}))
        if page['kind']=='chapter':
            body.append(paragraph(page['chapter'],'Heading1',pagebreak=i not in [2,8]));body.append(paragraph(page['title'],'Heading2'))
        else:body.append(paragraph(page['title'],'Heading1',pagebreak=i not in [2,8]))
        if page['kind']=='toc':
            field=paragraph();field.append(fieldpart('begin'));field.append(fieldpart(None,' TOC \\b MainContent \\o "1-1" \\h \\z '));field.append(fieldpart('separate'));body.append(field)
        for it in resolved_items(i,page):
            k=it[0]
            if k=='h':body.append(paragraph(it[1],'Heading2'))
            elif k in ['p','note','eq']:body.append(paragraph(it[1],'Note' if k=='note' else 'Normal',center=k=='eq'))
            elif k=='fig':body.append(picture(it[1],WIDTH,it[3]*.85));body.append(paragraph(it[2],'Caption',True))
            elif k=='plate':
                tab=el('w:tbl');pr=el('w:tblPr');pr.append(el('w:tblW',{'w:w':'0','w:type':'auto'}));tab.append(pr)
                for start in [0,4]:
                    tr=el('w:tr');tab.append(tr)
                    for file,label in it[1][start:start+4]:
                        tc=el('w:tc');tr.append(tc);tcp=el('w:tcPr');tcp.append(el('w:tcW',{'w:w':'2200','w:type':'dxa'}));tc.append(tcp)
                        tc.append(picture(file,100,88));tc.append(paragraph(label,'Caption',True))
                body.append(tab);body.append(paragraph(it[2],'Caption',True))
            elif k=='table':
                if it[1]:body.append(paragraph(it[1],'Caption',True))
                body.append(wordtable(it[2],it[3]))
            elif k in ['tocrow','listrow']:body.append(paragraph(it[1]+'  ········  '+it[2],'TOC'))
        if page['kind']=='toc':
            field=paragraph();field.append(fieldpart('end'));body.append(field)
        if i==7:body[-1].find('{%s}pPr'%NS['w']).append(section('rIdRoman','lowerRoman',1))
    body.append(el('w:bookmarkEnd',{'w:id':'100'}))
    body.append(section('rIdPage','decimal',1))
    styles=el('w:styles');defaults=el('w:docDefaults');rdef=el('w:rPrDefault');rp=el('w:rPr');rp.append(el('w:rFonts',{'w:ascii':'Times New Roman','w:hAnsi':'Times New Roman','w:cs':'Times New Roman'}));rp.append(el('w:sz',{'w:val':'24'}));rp.append(el('w:lang',{'w:val':'fr-FR'}));rdef.append(rp);defaults.append(rdef);styles.append(defaults)
    for name,size,bold,color in [('Normal',24,False,'171717'),('Heading1',36,True,'477FB9'),('Heading2',25,True,'173D64'),('Cover',29,True,'173D64'),('Institution',22,True,'173D64'),('Caption',19,True,'173D64'),('TableText',20,False,'171717'),('Note',21,False,'59636C'),('TOC',21,False,'171717')]:
        attrs={'w:type':'paragraph','w:styleId':name}
        if name=='Normal':attrs['w:default']='1'
        s=el('w:style',attrs);s.append(el('w:name',{'w:val':name}));pp=el('w:pPr');pp.append(el('w:spacing',{'w:after':'130' if name not in ['TableText','TOC'] else '70','w:line':'305','w:lineRule':'auto'}))
        if name=='Normal':pp.append(el('w:jc',{'w:val':'both'}));pp.append(el('w:ind',{'w:firstLine':'240'}))
        if name in ['Heading1','Heading2','Caption']:pp.append(el('w:keepNext'))
        if name=='Heading1':pp.append(el('w:outlineLvl',{'w:val':'0'}))
        if name=='Heading2':pp.append(el('w:outlineLvl',{'w:val':'1'}))
        s.append(pp);rr=el('w:rPr');rr.append(el('w:sz',{'w:val':size}));rr.append(el('w:color',{'w:val':color}))
        if bold:rr.append(el('w:b'))
        if name=='Note':rr.append(el('w:i'))
        s.append(rr);styles.append(s)
    rels.append(('rIdStyles','http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles','styles.xml'))
    for rid,target in [('rIdRoman','footer-roman.xml'),('rIdPage','footer-main.xml')]:rels.append((rid,'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',target))
    relxml='<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+''.join(f'<Relationship Id="{r}" Type="{t}" Target="{target}"/>' for r,t,target in rels)+'</Relationships>'
    ctypes='''<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'''
    ctypes=ctypes.replace('</Types>','<Override PartName="/word/footer-roman.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/footer-main.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>')
    target=ROOT/'AQuaQuality_Rapport_PFM_editable.docx'
    with ZipFile(target,'w',ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml',ctypes);z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr('word/document.xml',ET.tostring(doc,encoding='utf-8',xml_declaration=True));z.writestr('word/styles.xml',ET.tostring(styles,encoding='utf-8',xml_declaration=True));z.writestr('word/_rels/document.xml.rels',relxml)
        footer=el('w:ftr');fp=paragraph(center=True);fp.append(fieldpart('begin'));fp.append(fieldpart(None,' PAGE '));fp.append(fieldpart('separate'));fp.append(el('w:r'));fp[-1].append(el('w:t',text='1'));fp.append(fieldpart('end'));footer.append(fp)
        for name in ['footer-roman.xml','footer-main.xml']:z.writestr('word/'+name,ET.tostring(footer,encoding='utf-8',xml_declaration=True))
        for file,(_,out) in media.items():z.write(ASSETS/file,'word/media/'+out)
    return target

def validate(pdf,docx):
    import pymupdf
    d=pymupdf.open(pdf);assert len(d)==len(PAGES),len(d)
    texts=[page.get_text() for page in d]
    assert all(len(t)>180 for t in texts)
    assert texts[0].count('Étudiant(e)')==6
    assert 'Professeur' in texts[0]
    assert len(d.get_toc())>=10
    # Reject replacement characters or any text drawn outside the printable content area.
    issues=[]
    for i,page in enumerate(d,1):
        for block in page.get_text('dict')['blocks']:
            if 'lines' not in block:continue
            for line in block['lines']:
                for span in line['spans']:
                    if '\ufffd' in span['text']:issues.append((i,'replacement character'))
                    x0,y0,x1,y1=span['bbox']
                    if x0<20 or x1>W-20 or y0<15 or y1>H-15:issues.append((i,span['text']))
    assert not issues,issues
    with ZipFile(docx) as z:
        assert z.testzip() is None
        for name in z.namelist():
            if name.endswith('.xml') or name.endswith('.rels'):ET.fromstring(z.read(name))
        text=ET.fromstring(z.read('word/document.xml'))
        ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
        wt=' '.join(text.itertext());assert wt.count('Étudiant(e)')==6
        assert len(text.findall('.//w:pageBreakBefore',ns))==len(PAGES)-3
        assert len(text.findall('.//w:sectPr',ns))==3
    # Contact sheets for visual inspection, and full-size samples.
    sheet=PILImage.new('RGB',(5*238,7*337),'#d6dce2')
    for i,pp in enumerate(d):
        pix=pp.get_pixmap(matrix=pymupdf.Matrix(.385,.385),alpha=False)
        im=PILImage.frombytes('RGB',[pix.width,pix.height],pix.samples)
        sheet.paste(im,((i%5)*238,(i//5)*337))
    sheet.save(ROOT/'evidence'/'report-contact.jpg',quality=93)
    for n in [0,5,12,16,23,27,28,31]:d[n].get_pixmap(matrix=pymupdf.Matrix(1.2,1.2)).save(str(ROOT/'evidence'/f'final-page-{n+1:02}.png'))
    result={'pages':len(d),'figures':sum(it[0]=='fig' for p in PAGES for it in p['items']),'tables':sum(it[0]=='table' and bool(it[1]) for p in PAGES for it in p['items']),'words_approx':sum(len(t.split()) for t in texts),'pdf_bytes':pdf.stat().st_size,'docx_bytes':docx.stat().st_size,'xml_valid':True,'pdf_bounds_valid':True,'student_fields':6,'professor_fields':1}
    (ROOT/'evidence'/'validation.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(result,indent=2))

if __name__=='__main__':
    import sys
    if '--reuse-assets' not in sys.argv:prepare_assets()
    from simple_diagrams import create_diagrams
    create_diagrams()
    pdf=build_pdf();docx=build_docx();validate(pdf,docx)
    (ROOT/'manuscript.json').write_text(json.dumps(PAGES,ensure_ascii=False,indent=2),encoding='utf-8')
