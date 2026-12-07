"""Rapport continu : nouvelles pages réservées aux chapitres et parties majeures."""
from pathlib import Path
import json,re,math,copy,hashlib
from xml.sax.saxutils import escape
from zipfile import ZipFile,ZIP_DEFLATED
from PIL import Image as PILImage
import pymupdf
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER,TA_JUSTIFY,TA_LEFT
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.pagesizes import A4
from reportlab.platypus import BaseDocTemplate,PageTemplate,Frame,Paragraph,Spacer,PageBreak,NextPageTemplate,Table,TableStyle,Image,KeepTogether,Preformatted,ActionFlowable
from reportlab.platypus.tableofcontents import TableOfContents
import build_report as legacy
from academic_content import PARTS,STUDENTS,MEMBERS,SUPERVISOR,PROJECT_NAME,PROJECT_SUBTITLE,REPORT_TYPE
from academic_figures import make_figures

ROOT=Path(__file__).resolve().parent;ASSETS=ROOT/'assets'
W,H=A4;M=70.866;WIDTH=W-2*M
DARK=colors.black;GRAY=colors.black
BODY=ParagraphStyle('Body',fontName='TNR',fontSize=12,leading=14.6,alignment=TA_JUSTIFY,firstLineIndent=17,spaceAfter=6,allowWidows=0,allowOrphans=0)
HEAD=ParagraphStyle('Heading2',fontName='TNR-Bold',fontSize=14,leading=18,spaceBefore=13,spaceAfter=9,keepWithNext=True,textColor=colors.black)
CH=ParagraphStyle('Chapter',fontName='TNR-Bold',fontSize=18,leading=23,spaceAfter=19,textColor=DARK,keepWithNext=True)
FRONT=ParagraphStyle('FrontTitle',parent=CH,alignment=TA_CENTER,textColor=colors.black)
CAP=ParagraphStyle('Caption',fontName='TNR',fontSize=10,leading=12.5,alignment=TA_CENTER,spaceBefore=6,spaceAfter=12)
NOTE=ParagraphStyle('Note',parent=BODY,fontName='TNR-Italic',fontSize=10.5,leading=13.5,firstLineIndent=0,textColor=GRAY,spaceBefore=5)
EQ=ParagraphStyle('Equation',fontName='TNR',fontSize=11.4,leading=15,alignment=TA_CENTER,spaceBefore=6,spaceAfter=10)
CELL=ParagraphStyle('Cell',fontName='TNR',fontSize=10.2,leading=12.6)
CELLHEAD=ParagraphStyle('CellHead',parent=CELL,fontName='TNR-Bold',textColor=DARK)
EVIDENCE=ROOT/'evidence'

class ListContents(TableOfContents):
    def __init__(self,event,*a,**kw):super().__init__(*a,**kw);self.event=event
    def notify(self,kind,stuff):
        if kind==self.event:super().notify('TOCEntry',stuff)

class SetHeader(ActionFlowable):
    def __init__(self,title):super().__init__();self.title=title
    def apply(self,doc):doc.current_header=self.title

class Report(BaseDocTemplate):
    def __init__(self,path):
        super().__init__(str(path),pagesize=A4,leftMargin=M,rightMargin=M,topMargin=64,bottomMargin=57,title=PROJECT_NAME+' — '+PROJECT_SUBTITLE,author=', '.join(STUDENTS))
        self.body_start=None;self.current_header=REPORT_TYPE;self.entries=[];self.figures=[];self.tables=[];self.pass_no=0
        frame=lambda:Frame(M,57,WIDTH,H-121,id='text',leftPadding=0,rightPadding=0,topPadding=0,bottomPadding=0)
        self.addPageTemplates([PageTemplate('Cover',[frame()],onPage=self.cover_page),PageTemplate('Front',[frame()],onPage=self.front_page),PageTemplate('Body',[frame()],onPage=self.body_page)])
    def beforeDocument(self):
        self.body_start=None;self.entries=[];self.figures=[];self.tables=[];self.current_header=REPORT_TYPE;self.pass_no+=1
    def cover_page(self,c,doc):
        def centered(txt,y,size=12,bold=True):c.setFont('TNR-Bold' if bold else 'TNR',size);c.setFillColor(colors.black);c.drawCentredString(W/2,y,txt)
        c.setStrokeColor(DARK);c.setLineWidth(1);c.rect(24,24,W-48,H-48);c.setLineWidth(.4);c.rect(28,28,W-56,H-56)
        c.drawImage(str(ASSETS/'university-logo.jpg'),W/2-175,H-153,width=350,height=113,preserveAspectRatio=True)
        centered('Université Cadi Ayyad — Faculté des Sciences Semlalia, Marrakech',H-170,10.8)
        centered('Filière : Sciences informatiques — S5   |   Module : IoT',H-190,11,False)
        c.setStrokeColor(DARK);c.line(54,H-203,W-54,H-203)
        centered(REPORT_TYPE,H-232,17)
        c.drawImage(str(ASSETS/'logo.jpg'),W/2-42,H-326,width=84,height=84,preserveAspectRatio=True)
        c.setStrokeColor(DARK);c.roundRect(48,H-466,W-96,121,9)
        centered(PROJECT_NAME,H-368,20)
        centered('A TinyML-Enabled Edge-IoT System for',H-391,13)
        centered('RealTime Water-Quality Anomaly Detection',H-410,13)
        centered('in Aquariums, Swimming Pools',H-429,13)
        centered('and Aquaculture Environments',H-448,13)
        c.setFillColor(colors.black);c.setFont('TNR-Bold',12);c.drawString(66,H-484,'Réalisé par :')
        c.setFont('TNR',11)
        for j,name in enumerate(MEMBERS):c.drawString(80,H-507-j*21,name)
        c.setFont('TNR-Bold',12);c.drawString(66,H-653,'Encadré par :');c.setFont('TNR',11);c.drawString(80,H-675,'Pr. '+SUPERVISOR)
        centered('Année universitaire 2026–2027',75,11,False);centered('Date de soutenance : 11/12/2026',56,10,False)
    def furniture(self,c,number,header):
        c.setFont('TNR-Bold',9.5);c.setFillColor(DARK);c.drawString(M,H-34,PROJECT_NAME)
        c.setFont('TNR',8.5);c.setFillColor(GRAY)
        while legacy.pdfmetrics.stringWidth(header,'TNR',8.5)>WIDTH-90:header=header[:-2]
        c.drawRightString(W-M,H-34,header);c.setStrokeColor(colors.black);c.setLineWidth(.4);c.line(M,H-44,W-M,H-44)
        c.setFont('TNR',10);c.setFillColor(colors.black);c.drawCentredString(W/2,30,number)
    def front_page(self,c,doc):self.furniture(c,legacy.roman(self.page-1),REPORT_TYPE)
    def body_page(self,c,doc):
        if self.body_start is None:self.body_start=self.page
        self.furniture(c,str(self.page-self.body_start+1),self.current_header)
    def afterFlowable(self,f):
        if hasattr(f,'entry'):
            level,title,key=f.entry;number=self.page-self.body_start+1
            self.canv.bookmarkPage(key)
            self.notify('TOCEntry',(level,escape(title),number,key));self.entries.append((level,title,number,key,self.page))
            if level==0:
                self.current_header=title;self.canv.addOutlineEntry(title,key,0,False)
        if hasattr(f,'caption'):
            kind,title,key=f.caption;number=self.page-self.body_start+1
            self.canv.bookmarkPage(key);self.notify(kind,(0,escape(title),number,key))
            (self.figures if kind=='FigureEntry' else self.tables).append((title,number,key,self.page))

def table_flow(it):
    _,caption,headers,rows,widths=it
    widths=[v/sum(widths)*WIDTH for v in widths] if widths else [WIDTH/len(headers)]*len(headers)
    data=[[Paragraph(escape(str(s)),CELLHEAD) for s in headers]]+[[Paragraph(escape(str(s)),CELL) for s in row] for row in rows]
    t=Table(data,colWidths=widths,repeatRows=1,hAlign='CENTER')
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#eeeeee')),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,colors.HexColor('#fafafa')]),('GRID',(0,0),(-1,-1),.3,colors.HexColor('#999999')),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4)]))
    return t

def build_pdf():
    target=ROOT/'AQuaQuality_Rapport_PFM.pdf';doc=Report(target);story=[]
    toc=TableOfContents();toc.dotsMinLevel=0
    compact_toc=TableStyle([('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),0),('TOPPADDING',(0,0),(-1,-1),0),('BOTTOMPADDING',(0,0),(-1,-1),0)])
    toc.tableStyle=compact_toc
    toc.levelStyles=[ParagraphStyle('TOC0',fontName='TNR-Bold',fontSize=10.5,leading=14,spaceBefore=7,leftIndent=0),ParagraphStyle('TOC1',fontName='TNR',fontSize=10,leading=13,leftIndent=12,firstLineIndent=0)]
    figs=ListContents('FigureEntry');tabs=ListContents('TableEntry')
    for lst in [figs,tabs]:lst.dotsMinLevel=0;lst.tableStyle=compact_toc;lst.levelStyles=[ParagraphStyle('List',fontName='TNR',fontSize=9.3,leading=12,spaceAfter=3)]
    for idx,part in enumerate(PARTS):
        if idx==0:story+=[Spacer(1,1),NextPageTemplate('Front'),PageBreak()];continue
        if idx>1 and idx!=3:
            if idx>=7:story.append(SetHeader(part['title']))
            if idx==7:story+=[NextPageTemplate('Body')]
            story.append(PageBreak())
        elif idx==3:story.append(Spacer(1,12))
        kind=part['kind'];title=part['title']
        titlep=Paragraph(escape(title),FRONT if idx<7 else CH)
        if idx>=7:titlep.entry=(0,title,f'part-{idx}')
        story.append(titlep)
        if kind=='toc':story.append(toc);continue
        if kind=='lists':story += [Paragraph('Figures',HEAD),figs,Paragraph('Tableaux',HEAD),tabs];continue
        for j,it in enumerate(part['items']):
            k=it[0]
            if k in ['p','h','note','eq']:
                st={'p':BODY,'h':HEAD,'note':NOTE,'eq':EQ}[k]
                if kind=='references' and k=='p':st=ParagraphStyle('Reference',parent=BODY,fontSize=11,leading=13.5,spaceAfter=7,firstLineIndent=0)
                f=Paragraph(it[1],st)
                if k=='h' and kind=='chapter':f.entry=(1,it[1],f'section-{idx}-{j}')
                story.append(f)
            elif k=='fig':
                path=ASSETS/it[1];iw,ih=PILImage.open(path).size;scale=min(WIDTH/iw,it[3]/ih)
                im=Image(str(path),width=iw*scale,height=ih*scale);im.hAlign='CENTER';cp=Paragraph(escape(it[2]),CAP);cp.caption=('FigureEntry',it[2],f'fig-{idx}-{j}')
                story.append(KeepTogether([Spacer(1,6),im,cp]))
            elif k=='plate':
                cells=[]
                label_style=ParagraphStyle('PhotoLabel',fontName='TNR-Bold',fontSize=9.5,leading=12,alignment=TA_CENTER)
                for file,label in it[1]:
                    path=ASSETS/file;iw,ih=PILImage.open(path).size;scale=min((WIDTH/4-12)/iw,88/ih)
                    im=Image(str(path),width=iw*scale,height=ih*scale);im.hAlign='CENTER'
                    cells.append([im,Spacer(1,4),Paragraph(escape(label),label_style)])
                grid=Table([cells[:4],cells[4:]],colWidths=[WIDTH/4]*4,hAlign='CENTER')
                grid.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'BOTTOM'),('ALIGN',(0,0),(-1,-1),'CENTER'),('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),8)]))
                cp=Paragraph(escape(it[2]),CAP);cp.caption=('FigureEntry',it[2],f'plate-{idx}-{j}')
                story.append(KeepTogether([grid,cp]))
            elif k=='table':
                if it[1]:
                    cp=Paragraph(escape(it[1]),ParagraphStyle('TC',parent=CAP,keepWithNext=True,spaceBefore=9,spaceAfter=6));cp.caption=('TableEntry',it[1],f'tab-{idx}-{j}');story.append(cp)
                story += [table_flow(it),Spacer(1,10)]
            elif k=='code':
                cs=ParagraphStyle('Code',fontName='Courier',fontSize=8.1,leading=11,backColor=colors.HexColor('#f4f4f4'),borderPadding=8,spaceBefore=7,spaceAfter=11)
                story.append(Preformatted(it[1],cs,maxLineLength=88))
    doc.multiBuild(story,maxPasses=8)
    mapping=dict(body_start=doc.body_start,entries=doc.entries,figures=doc.figures,tables=doc.tables)
    (EVIDENCE/'academic-pagination.json').write_text(json.dumps(mapping,ensure_ascii=False,indent=2),encoding='utf-8')
    return target,mapping

def build_docx(mapping):
    # Reuse the verified OOXML image/table writer, with breaks only at major parts.
    parts=copy.deepcopy(PARTS)
    parts[0]['items']=[]
    for part in parts:
        if part['kind']=='chapter':part['kind']='body'
        part['items']=[('table','',['Extrait'],[[line] for line in it[1].splitlines()],[415]) if it[0]=='code' else it for it in part['items']]
    legacy.PAGES=parts
    def resolved(i,part):
        if part['kind']=='toc':return [('tocrow',title,str(n),0,level==0) for level,title,n,key,physical in mapping['entries']]
        if part['kind']=='lists':return [('h','Liste des figures')]+[('listrow',title,str(n),0) for title,n,key,physical in mapping['figures']]+[('h','Liste des tableaux')]+[('listrow',title,str(n),0) for title,n,key,physical in mapping['tables']]
        return part['items']
    legacy.resolved_items=resolved
    # The existing cover structure is retained with the new project title and year.
    path=legacy.build_docx()
    # Replace text nodes as XML, preserving all images, sections and page fields.
    from xml.etree import ElementTree as ET
    with ZipFile(path) as z:files={name:z.read(name) for name in z.namelist()}
    xml=ET.fromstring(files['word/document.xml']);ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
    replacements={'AQuaQuality':PROJECT_NAME,'Mémoire de Projet de Fin de Module':REPORT_TYPE,'Conception et réalisation d’un système IoT':PROJECT_SUBTITLE,'de surveillance et de prévision de la qualité de l’eau':'','Année universitaire : à renseigner':'Année universitaire 2026–2027','Département / filière à renseigner':'Filière : Sciences informatiques — S5 | Module : IoT','Soutenance : date à renseigner':'Date de soutenance : 11/12/2026'}
    for node in xml.findall('.//w:t',ns):
        if node.text in replacements:node.text=replacements[node.text]
        elif node.text and re.match(r'^Étudiant\(e\) [1-6] : \.+$',node.text):node.text=MEMBERS[int(re.search(r'[1-6]',node.text).group())-1]
        elif node.text and re.match(r'^Professeur : \.+$',node.text):node.text='Pr. '+SUPERVISOR
    for instr in xml.findall('.//w:instrText',ns):
        if instr.text and 'TOC ' in instr.text:instr.text=instr.text.replace('"1-1"','"1-2"')
    for para in xml.findall('.//w:p',ns):
        if ''.join(para.itertext())=='Abstract':
            pr=para.find('w:pPr',ns)
            br=pr.find('w:pageBreakBefore',ns) if pr is not None else None
            if br is not None:pr.remove(br)
    body=xml.find('w:body',ns)
    for para in list(body):
        st=para.find('w:pPr/w:pStyle',ns)
        if st is not None and st.get('{'+ns['w']+'}val')=='Cover' and not ''.join(para.itertext()).strip():body.remove(para)
    files['word/document.xml']=ET.tostring(xml,encoding='utf-8',xml_declaration=True)
    styles=ET.fromstring(files['word/styles.xml'])
    for st in styles.findall('w:style',ns):
        if st.get('{'+ns['w']+'}styleId')=='Heading2':
            sz=st.find('w:rPr/w:sz',ns)
            if sz is not None:sz.set('{'+ns['w']+'}val','28')
    files['word/styles.xml']=ET.tostring(styles,encoding='utf-8',xml_declaration=True)
    for filename in ['word/document.xml','word/styles.xml','word/footer-roman.xml','word/footer-main.xml']:
        tree=ET.fromstring(files[filename])
        for node in tree.iter():
            for attr,value in list(node.attrib.items()):
                if attr=='{'+ns['w']+'}color' or (node.tag=='{'+ns['w']+'}color' and attr=='{'+ns['w']+'}val'):node.set(attr,'000000')
                if node.tag=='{'+ns['w']+'}shd' and attr=='{'+ns['w']+'}fill':node.set(attr,'EEEEEE')
        files[filename]=ET.tostring(tree,encoding='utf-8',xml_declaration=True)
    with ZipFile(path,'w',ZIP_DEFLATED) as z:
        for name,data in files.items():z.writestr(name,data)
    return path

def validate(pdf,docx,mapping):
    from xml.etree import ElementTree as ET
    d=pymupdf.open(pdf);issues=[];alltext='\n'.join(p.get_text() for p in d)
    assert 30<=len(d)<=35,len(d)
    assert len(mapping['figures'])==14,len(mapping['figures'])
    assert len(mapping['tables'])==18,len(mapping['tables'])
    assert all(name in d[0].get_text() for name in MEMBERS+[SUPERVISOR])
    for term in ['681','684','677 200','Mamdani','Random Forest','6.5.']:
        assert term in alltext,term
    assert not re.search(r'bibliographie|annexe|sources expérimentales internes',alltext,re.I)
    for i,p in enumerate(d,1):
        for b in p.get_text('dict')['blocks']:
            for line in b.get('lines',[]):
                for s in line['spans']:
                    if '\ufffd' in s['text']:issues.append((i,'replacement',s['text']))
                    x0,y0,x1,y1=s['bbox']
                    if x0<20 or x1>W-20 or y0<15 or y1>H-15:issues.append((i,'bounds',s['text']))
    assert not issues,issues[:10]
    text_colors={s['color'] for page in d for b in page.get_text('dict')['blocks'] for line in b.get('lines',[]) for s in line['spans']}
    assert text_colors=={0},text_colors
    with ZipFile(docx) as z:
        assert z.testzip() is None
        for n in z.namelist():
            if n.endswith('.xml') or n.endswith('.rels'):ET.fromstring(z.read(n))
        xt=' '.join(ET.fromstring(z.read('word/document.xml')).itertext())
        assert 'Mamdani' in xt and 'Bibliographie' not in xt
        assert all(name in xt for name in MEMBERS+[SUPERVISOR])
    cols=5;rows=math.ceil(len(d)/cols);sheet=PILImage.new('RGB',(cols*238,rows*337),'#d7dde3')
    for i,p in enumerate(d):
        pix=p.get_pixmap(matrix=pymupdf.Matrix(.385,.385),alpha=False);im=PILImage.frombytes('RGB',[pix.width,pix.height],pix.samples);sheet.paste(im,((i%cols)*238,(i//cols)*337))
    sheet.save(EVIDENCE/'academic-contact.jpg',quality=93)
    for title,n,key,physical in mapping['figures']:
        if any(v in title for v in ['Figure 1 —','Figure 2 —','Figure 3 —','Figure 6 —','Figure 10 —']):d[physical-1].get_pixmap(matrix=pymupdf.Matrix(1.2,1.2)).save(str(EVIDENCE/f'academic-page-{physical:02}.png'))
    d[0].get_pixmap(matrix=pymupdf.Matrix(1.2,1.2)).save(str(EVIDENCE/'academic-cover.png'))
    result={'pages':len(d),'body_pages':len(d)-mapping['body_start']+1,'figures':len(mapping['figures']),'tables':len(mapping['tables']),'words_approx':len(alltext.split()),'pdf_bytes':pdf.stat().st_size,'docx_bytes':docx.stat().st_size,'toc_entries':len(mapping['entries']),'xml_valid':True,'pdf_bounds_valid':True,'body_start_physical':mapping['body_start']}
    (EVIDENCE/'validation.json').write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(result,indent=2))

if __name__=='__main__':
    make_figures();pdf,mapping=build_pdf();docx=build_docx(mapping);validate(pdf,docx,mapping)
    (ROOT/'manuscript.json').write_text(json.dumps(PARTS,ensure_ascii=False,indent=2),encoding='utf-8')
