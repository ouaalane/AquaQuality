"""Version simplifiée : mêmes pages et présentation, explications accessibles."""
PAGES=[]
def page(title,chapter='',kind='body',items=None):
    PAGES.append(dict(title=title,chapter=chapter,kind=kind,items=items or []))
def p(text):return ('p',text)
def h(text):return ('h',text)
def note(text):return ('note',text)
def fig(file,caption,height=210):return ('fig',file,caption,height)
def table(caption,headers,rows,widths=None):return ('table',caption,headers,rows,widths)

page('Page de garde',kind='cover')
page('Dédicace et remerciements',kind='front',items=[
 h('Dédicace'),
 p('Nous dédions ce travail à nos familles pour leur soutien, leur patience et leurs encouragements tout au long de notre parcours. Leur confiance nous a aidés à avancer et à poursuivre nos efforts.'),
 p('Nous le dédions également à nos amis et à toutes les personnes qui nous ont accompagnés pendant la réalisation de ce projet.'),
 h('Remerciements'),
 p('Nous remercions notre professeur encadrant pour ses conseils et son accompagnement. Ses remarques nous ont aidés à organiser notre travail et à améliorer notre projet.'),
 p('Nous adressons nos remerciements à l’ensemble de nos enseignants pour les connaissances qu’ils nous ont transmises. Ce projet nous a permis de mettre en pratique plusieurs notions étudiées en électronique, en programmation et en réseau.'),
 p('Nous remercions également les personnes qui nous ont aidés pendant le montage et les essais. Les échanges et le travail en équipe ont joué un rôle important dans l’avancement du projet.'),
 p('Nous exprimons enfin notre reconnaissance aux membres du jury pour le temps consacré à la lecture de ce rapport et à l’évaluation de notre travail.'),
 p('Ce mémoire présente le résultat de notre collaboration autour d’AQuaQuality, depuis le choix des composants jusqu’à l’affichage des mesures sur une page web.')])
page('Résumé',kind='front',items=[
 p('Ce rapport présente AQuaQuality, un système connecté destiné au suivi de plusieurs caractéristiques de l’eau. L’objectif est de faciliter la consultation des mesures et de signaler certaines variations, sans devoir rester en permanence à côté du bassin.'),
 p('Le système utilise une carte ESP32 reliée à des capteurs de pH, de température, de TDS, de turbidité et de niveau. Le pH indique si l’eau est acide ou basique. Le TDS donne une estimation des matières dissoutes. La turbidité renseigne sur le caractère clair ou trouble de l’eau. Le dernier capteur indique le niveau d’immersion près de la sonde.'),
 p('L’ESP32 réalise deux traitements dans la couche edge : la logique floue détermine l’état actuel de l’eau, et Random Forest calcule les prévisions. Un écran LCD affiche les informations sur place. Une LED et un buzzer signalent une situation critique détectée dans les mesures. Une carte microSD conserve les données et les modèles de prévision.'),
 p('La connexion Wi-Fi permet d’envoyer les informations vers un serveur avec le protocole MQTT. Le serveur utilise Node.js et MongoDB pour recevoir et conserver les données. Une interface web permet ensuite de consulter l’état de l’eau, les graphiques, les prévisions et les paramètres.'),
 p('Le projet est présenté en quatre couches : la perception pour les capteurs, l’edge computing pour le traitement sur l’ESP32, le réseau pour la communication et l’application pour les services et l’affichage. Quatre profils sont proposés : eau douce naturelle, aquarium, aquaculture et piscine.'),
 p('Le montage, les captures et les journaux disponibles montrent plusieurs fonctions en marche. Les prévisions présentées en mode démonstration utilisent cependant des données d’exemple. Des mesures de référence et des essais plus longs restent nécessaires pour vérifier la précision du système. AQuaQuality est un outil de suivi ; il ne permet pas de déclarer une eau potable.'),
 h('Mots-clés'),p('Internet des objets ; ESP32 ; capteurs ; eau ; Wi-Fi ; MQTT ; serveur ; interface web.')])
page('Abstract',kind='front',items=[
 p('This report presents AQuaQuality, a connected system for monitoring several water parameters. Its purpose is to make measurements easier to consult and to highlight changes without requiring the user to remain next to the tank.'),
 p('The system uses an ESP32 board connected to pH, temperature, TDS, turbidity and water-level sensors. pH indicates whether the water is acidic or alkaline. TDS estimates the amount of dissolved substances. Turbidity indicates how clear or cloudy the water is. The level strip detects local immersion near the sensor.'),
 p('The ESP32 performs two tasks in the edge layer: fuzzy logic determines the current water condition, and Random Forest calculates forecasts. An LCD screen displays information near the device. An LED and a buzzer signal a critical condition detected in current measurements. A microSD card stores the data and forecasting models.'),
 p('Wi-Fi connects the device to a server. MQTT carries messages between the device and the server. Node.js handles the server application, while MongoDB stores the measurements. A web interface provides access to current values, charts, forecasts and settings.'),
 p('The project is explained through four layers: perception for sensing, edge computing for local processing on the ESP32, the network for communication and the application for services and display. Four profiles are provided: natural freshwater, aquarium, aquaculture and swimming pool.'),
 p('The available prototype photographs, screenshots and logs show several working functions. Forecasts shown in demonstration mode use example history rather than a long period of real measurements from the prototype. Sensor calibration and longer tests are still needed to assess accuracy. The system supports water monitoring and does not certify drinking-water safety.'),
 h('Keywords'),p('Internet of Things; ESP32; water sensors; Wi-Fi; MQTT; server; web interface.')])
page('Nomenclature',kind='front',items=[
 p('Le tableau suivant explique les principaux termes utilisés dans ce rapport. Chaque technologie est ensuite présentée avec son rôle dans le projet.'),
 table('', ['Terme','Explication simple'],[
 ['IoT','Internet des objets : objets capables de mesurer et d’échanger des informations.'],
 ['ESP32','Carte programmable qui lit les capteurs et se connecte au Wi-Fi.'],
 ['Edge computing','Traitement sur l’ESP32 : décision par logique floue et prévision par Random Forest.'],
 ['Capteur','Composant qui transforme une grandeur physique en information.'],
 ['pH','Indication de l’acidité ou du caractère basique de l’eau.'],
 ['TDS','Estimation de la quantité de matières dissoutes dans l’eau.'],
 ['Turbidité','Indication du caractère clair ou trouble de l’eau.'],
 ['ppm / NTU','Unités employées pour le TDS et la turbidité.'],
 ['GPIO','Broche de la carte utilisée pour recevoir ou envoyer un signal.'],
 ['LCD','Petit écran qui affiche les informations sur le montage.'],
 ['microSD','Carte mémoire pour enregistrer des données.'],
 ['Wi-Fi','Connexion sans fil entre l’ESP32 et le point d’accès réseau.'],
 ['MQTT','Protocole utilisé pour échanger les messages du système.'],
 ['Serveur','Ordinateur distant qui reçoit et met à disposition les données.'],
 ['Node.js','Outil qui permet d’exécuter le programme du serveur.'],
 ['MongoDB','Base de données qui conserve les informations.'],
 ['HTML / CSS / JavaScript','Technologies utilisées pour construire la page web.'],
 ['HTTP / HTTPS','Protocoles utilisés pour accéder aux services web ; HTTPS protège les échanges.'],
 ['API','Point d’accès permettant à la page web de demander des données au serveur.'],
 ['Profil','Ensemble de réglages adapté à un type d’utilisation.'],
 ['Prévision','Estimation de ce qui pourrait se produire plus tard.']], [80,335]),
 note('Le terme « démonstration » désigne ici un affichage ou un calcul réalisé avec des données d’exemple.')])
page('Table des matières',kind='toc')
page('Listes des figures et des tableaux',kind='lists')
page('Introduction générale',chapter='Introduction générale',items=[
 p('L’eau est utilisée dans de nombreux domaines : les habitations, les piscines, les aquariums et les bassins d’élevage. Dans ces environnements, il est utile de suivre régulièrement certaines de ses caractéristiques. Une variation de température, un changement de pH ou une eau plus trouble peuvent attirer l’attention de l’utilisateur.'),
 p('Les contrôles manuels demandent de se déplacer et de réaliser des mesures à différents moments. Entre deux contrôles, une variation peut passer inaperçue. Un système connecté apporte une aide en regroupant les mesures et en permettant leur consultation à distance.'),
 p('Dans ce cadre, nous avons réalisé AQuaQuality. Ce projet associe des capteurs, une carte ESP32, une connexion réseau et une interface web. Les capteurs lisent les caractéristiques de l’eau. La carte traite ces informations, les affiche localement et les envoie vers un serveur. L’utilisateur peut ensuite consulter les résultats dans son navigateur.'),
 p('Le système propose aussi un état général et des avertissements. Une fonction de prévision permet d’afficher une estimation de certaines valeurs futures. Ces fonctions complètent les mesures et doivent être utilisées en tenant compte des limites des capteurs et des données disponibles.'),
 p('Ce rapport explique le projet avec une progression simple. Le premier chapitre présente le contexte, l’Internet des objets et les quatre couches du système. Le deuxième décrit le matériel et le montage. Le troisième présente les technologies, le traitement local, le réseau et l’interface web. Le quatrième explique le fonctionnement, les essais et les améliorations possibles.'),
 p('L’objectif est de montrer le rôle de chaque élément et la manière dont les informations passent de l’eau à l’écran. Les développements mathématiques et les détails du code ne sont pas nécessaires pour comprendre cette présentation.'),
 note('AQuaQuality suit certains paramètres de l’eau. Il ne mesure pas tous les polluants ni les microbes et ne remplace pas une analyse de laboratoire.')])

C1='Chapitre I — Contexte général du projet'
page('Présentation et objectifs',C1,'chapter',[
 p('Ce chapitre présente le problème étudié, le principe de l’Internet des objets et les besoins auxquels répond AQuaQuality. Il donne une vue d’ensemble avant de décrire le matériel et les logiciels.'),
 h('I.1. Présentation du projet'),
 p('AQuaQuality est un projet de suivi de l’eau. Il regroupe plusieurs mesures sur un seul montage et les rend consultables sur place ou à distance. Le nom du projet met en avant son domaine d’application : l’observation de la qualité de l’eau.'),
 p('Le montage est destiné à servir de prototype. Il permet de relier les connaissances d’électronique, de programmation et de réseau dans une même réalisation. Les photographies et les captures présentées dans ce rapport montrent les éléments utilisés et l’application obtenue.'),
 h('I.2. Problème rencontré'),
 p('Lorsqu’un bassin est contrôlé uniquement de temps en temps, il est difficile de connaître son évolution entre deux mesures. Les informations peuvent aussi être dispersées entre plusieurs appareils. L’utilisateur a donc besoin d’une présentation claire et d’un accès plus pratique aux résultats.'),
 h('I.3. Objectifs de la solution'),
 p('Notre objectif principal est de réunir les mesures du pH, de la température, du TDS, de la turbidité et du niveau. Le système doit afficher les valeurs, signaler les situations critiques, enregistrer les données et permettre leur consultation sur une page web.'),
 p('La solution doit rester compréhensible pour l’utilisateur. Une valeur doit être accompagnée de son nom et de son unité. En cas de problème, l’affichage doit aider à identifier le paramètre concerné. Le suivi de l’historique permet ensuite de voir si la situation s’améliore ou se dégrade.')])
page('Internet des objets et couches du système',C1,items=[
 h('I.4. Principe de l’Internet des objets'),
 p('L’Internet des objets, souvent appelé IoT, consiste à relier des objets à un réseau pour échanger des informations. Un objet connecté peut mesurer une température, envoyer une valeur ou recevoir une commande. Dans notre projet, l’objet connecté est le montage construit autour de l’ESP32.'),
 h('I.5. Les quatre couches d’AQuaQuality'),
 p('Nous distinguons quatre couches. La perception mesure l’eau. L’edge computing réalise la décision par logique floue et la prévision par Random Forest sur l’ESP32. Le réseau transporte les informations. L’application les conserve et les présente à l’utilisateur.'),
 fig('layers-simple.png','Figure 1 — Les quatre couches du système AQuaQuality.',215),
 table('Tableau 1 — Rôle des couches dans le projet.',['Couche','Éléments du projet','Rôle'],[
 ['Perception','Capteurs de l’eau.','Mesurer et fournir les signaux.'],
 ['Edge computing','ESP32 et modèles sur microSD.','Décision par logique floue ; prévision par Random Forest.'],
 ['Réseau','Wi-Fi, Internet et MQTT.','Transporter les informations.'],
 ['Application','Serveur, base de données et interface web.','Conserver les mesures et les afficher.']], [80,157,178]),
 p('Sur l’ESP32, la logique floue combine les mesures pour décider de l’état actuel. Random Forest utilise l’historique pour estimer les valeurs futures. Ces deux calculs sont réalisés dans la couche edge. Le réseau transmet ensuite les résultats au serveur pour leur affichage sur la page web.')])
page('Besoins et domaines d’utilisation',C1,items=[
 h('I.6. Besoins de l’utilisateur'),
 p('L’utilisateur souhaite savoir ce qui se passe dans son installation sans devoir examiner chaque capteur séparément. Il doit pouvoir lire les valeurs actuelles, retrouver les anciennes mesures et repérer rapidement un avertissement. L’accès depuis un navigateur évite d’installer une application particulière.'),
 table('Tableau 2 — Besoins et fonctions proposées.',['Besoin','Fonction proposée'],[
 ['Voir les mesures actuelles','Cartes de mesure et écran LCD.'],
 ['Repérer un problème','État général et message sur le paramètre concerné.'],
 ['Être averti près du montage','LED et buzzer en cas de mesure critique.'],
 ['Suivre l’évolution','Enregistrement et graphiques d’historique.'],
 ['Consulter à distance','Interface web reliée au serveur.'],
 ['Adapter les réglages','Choix d’un profil d’utilisation.']], [140,275]),
 h('I.7. Les quatre profils'),
 p('Le système propose quatre profils : eau douce naturelle, aquarium, aquaculture et piscine. Un profil regroupe les réglages utilisés pour interpréter les mesures. Cette organisation est utile car les conditions recherchées changent selon l’installation.'),
 p('Par exemple, une température adaptée à un aquarium tropical ne convient pas forcément à tous les autres usages. L’utilisateur choisit donc le profil correspondant à son installation. Les réglages restent à vérifier pour le type de bassin et, dans le cas d’animaux, pour les espèces présentes.'),
 h('I.8. Limite du suivi'),
 p('Les capteurs donnent des informations utiles, mais ils ne couvrent pas tous les aspects de l’eau. Le projet ne mesure pas directement les microbes, le chlore ou l’oxygène dissous. Un bon état affiché signifie seulement que les mesures suivies correspondent aux réglages choisis.')])
page('Étude de la solution et cahier des charges',C1,items=[
 h('I.9. Solution retenue'),
 p('AQuaQuality réunit plusieurs capteurs et un affichage distant pour faciliter le suivi de l’eau. Les mesures sont traitées sur l’ESP32, puis transmises à l’interface web. Chaque élément possède un rôle précis dans cette organisation.'),
 p('Nous avons retenu une carte ESP32 pour sa programmation et sa connexion Wi-Fi. Les informations restent visibles sur un écran local et sont également envoyées au serveur. La carte mémoire complète l’ensemble en conservant des données près du dispositif.'),
 table('Tableau 3 — Cahier des charges simplifié.',['Élément attendu','Description'],[
 ['Mesures','Lire le pH, la température, le TDS, la turbidité et le niveau.'],
 ['Affichage local','Présenter les informations sur un écran LCD.'],
 ['Alerte','Activer une LED et un buzzer pour une mesure critique.'],
 ['Enregistrement','Conserver les données sur carte mémoire et sur le serveur.'],
 ['Communication','Utiliser le Wi-Fi et MQTT pour les échanges.'],
 ['Interface web','Afficher les mesures, l’historique, les prévisions et les réglages.'],
 ['Maintenance','Prévoir le choix du profil et le remplacement de l’eau.']], [111,304]),
 h('I.10. Étapes de réalisation'),
 p('Le travail a été organisé autour de plusieurs étapes : comprendre le besoin, choisir le matériel, préparer le montage, programmer l’ESP32, établir la communication et réaliser la page web. Les essais ont ensuite permis de vérifier plusieurs parties de cette chaîne.'),
 h('I.11. Conclusion du chapitre'),
 p('AQuaQuality repose sur une idée simple : mesurer l’eau, traiter les valeurs sur place, transmettre les informations et les rendre faciles à consulter. Les quatre couches donnent une vue claire de l’ensemble. Le chapitre suivant présente les composants utilisés pour construire le dispositif.')])

C2='Chapitre II — Matériel et réalisation du montage'
page('Vue d’ensemble du matériel',C2,'chapter',[
 p('Ce chapitre décrit les composants d’AQuaQuality et le rôle de chacun. Il présente d’abord l’ensemble du montage, puis les capteurs, les éléments d’affichage et les principaux branchements.'),
 h('II.1. Organisation du montage'),
 p('Le montage est construit autour de l’ESP32. Les capteurs lui fournissent les mesures. La carte utilise ensuite l’écran, la LED et le buzzer pour informer l’utilisateur. La microSD sert à conserver les données et les fichiers de prévision.'),
 fig('hardware-simple.png','Figure 2 — Les principaux éléments matériels du projet.',240),
 h('II.2. Rôle de chaque groupe'),
 p('Les capteurs constituent les entrées du système : ils apportent les informations sur l’eau. L’ESP32 lit ces entrées et exécute le programme. L’écran et les avertisseurs constituent les sorties : ils rendent le résultat visible ou audible.'),
 p('Les fils et la plaque d’essai permettent de relier les éléments pendant la réalisation. Cette solution facilite les modifications et les essais. Une version destinée à une utilisation prolongée demanderait un montage plus solide et une meilleure protection contre l’humidité.'),
 p('Le schéma présente les relations entre les composants. Les numéros de broches utilisés sont regroupés plus loin et dans les annexes pour faciliter la lecture du montage.')])
page('La carte ESP32',C2,items=[
 h('II.3. Présentation de la carte'),
 p('L’ESP32 est une carte programmable qui commande le dispositif. Elle possède un microcontrôleur, c’est-à-dire un composant capable d’exécuter un programme et de communiquer avec d’autres éléments. Son Wi-Fi intégré permet d’envoyer les informations sans ajouter un module réseau séparé.'),
 p('La carte possède plusieurs broches de connexion. Certaines lisent des signaux provenant des capteurs. D’autres commandent l’écran ou les avertisseurs. Le programme précise le rôle de chaque broche et l’ordre des opérations.'),
 table('Tableau 4 — Fonctions assurées par l’ESP32.',['Fonction','Explication'],[
 ['Lecture','Récupérer les informations des capteurs.'],
 ['Traitement','Convertir les signaux et déterminer l’état affiché.'],
 ['Affichage','Envoyer les textes vers le LCD.'],
 ['Alerte','Commander la LED et le buzzer.'],
 ['Enregistrement','Écrire les données sur la microSD.'],
 ['Communication','Se connecter au Wi-Fi et envoyer les messages.'],
 ['Prévision','Utiliser les modèles installés sur la carte mémoire.']], [104,311]),
 h('II.4. Pourquoi ce choix ?'),
 p('L’ESP32 réunit dans une seule carte les fonctions de commande et de connexion. Il est adapté à un projet pédagogique dans lequel il faut lire plusieurs capteurs et échanger avec un serveur. Il se programme avec les outils Arduino utilisés dans le projet.'),
 h('II.5. Points importants pour le branchement'),
 p('Les entrées de l’ESP32 fonctionnent avec des niveaux de tension limités à 3,3 V. Les sorties de certains modules doivent donc être adaptées avant leur branchement. Les masses des éléments reliés doivent également être communes. Le choix des broches tient compte de l’utilisation du Wi-Fi et des différents capteurs.')])
page('Les capteurs de pH et de température',C2,items=[
 h('II.6. Le capteur de pH'),
 p('Le pH indique si l’eau est acide, proche de la neutralité ou basique. Une valeur proche de 7 correspond à une eau neutre dans les conditions habituelles. Cette mesure est utile pour observer un changement et pour comparer l’eau aux réglages du profil sélectionné.'),
 p('La sonde de pH comprend une électrode placée dans l’eau. Elle est reliée à une carte de conditionnement qui prépare le signal pour la lecture. L’électrode ne se branche donc pas directement sur l’ESP32. Le programme transforme la tension lue en une valeur de pH.'),
 p('Pour obtenir des valeurs fiables, la sonde doit être réglée avec des solutions dont le pH est connu. Cette opération est appelée étalonnage. Elle permet d’adapter le calcul au capteur réellement utilisé.'),
 h('II.7. La sonde de température DS18B20'),
 p('Le DS18B20 fournit la température de l’eau en degrés Celsius. Il communique avec l’ESP32 par une liaison numérique : le programme récupère directement une valeur de température. Une résistance de rappel est utilisée sur la ligne de communication.'),
 p('La température aide à suivre les conditions du bassin. Elle intervient aussi dans le traitement de la mesure TDS. Pendant les essais, il est utile de comparer la valeur obtenue avec un thermomètre de référence.'),
 table('Tableau 5 — Comparaison des deux capteurs.',['Capteur','Information','Liaison avec l’ESP32'],[
 ['pH','Acidité ou caractère basique.','Signal analogique préparé par une carte.'],
 ['DS18B20','Température en °C.','Communication numérique.']], [76,159,180]),
 h('II.8. Utilisation dans le montage'),
 p('Les sondes sont placées dans le récipient alors que les cartes et les connexions restent au sec. Il faut attendre que les valeurs se stabilisent avant de les comparer. Le nettoyage et la bonne position des sondes participent également à la qualité des mesures.')])
page('TDS, turbidité et niveau d’eau',C2,items=[
 h('II.9. Le capteur TDS'),
 p('Le TDS donne une estimation de la quantité de matières dissoutes, comme certains sels et minéraux. La valeur est affichée en ppm. Le module utilise une mesure électrique pour calculer cette estimation ; il ne reconnaît pas séparément chaque substance présente dans l’eau.'),
 p('La température peut modifier le signal. Le programme tient donc compte de la température mesurée. La plage réellement utilisable et le réglage du module doivent être vérifiés avec une solution de référence. La documentation d’un modèle comparable aide à comprendre le principe, mais ne remplace pas cette vérification.'),
 h('II.10. Le capteur de turbidité'),
 p('La turbidité décrit le caractère plus ou moins trouble de l’eau. Le capteur utilise la lumière pour détecter des changements liés aux particules. Le programme convertit son signal et présente une estimation en NTU.'),
 p('La lecture peut être influencée par les bulles, la lumière extérieure et la saleté sur la sonde. Il faut donc conserver des conditions proches d’un essai à l’autre. Des références connues sont nécessaires pour vérifier le calcul utilisé.'),
 h('II.11. Le capteur de niveau'),
 p('La bande de niveau réagit à son immersion. Le système peut ainsi repérer une situation de niveau bas près de la sonde. Il s’agit d’une mesure locale : une courte bande ne permet pas de connaître à elle seule le volume total d’un grand bassin.'),
 table('Tableau 6 — Informations fournies par les trois voies.',['Voie','Ce que l’on observe','Limite principale'],[
 ['TDS','Évolution des matières dissoutes.','Ne donne pas la nature des substances.'],
 ['Turbidité','Eau plus claire ou plus trouble.','Sensible aux conditions de mesure.'],
 ['Niveau','Immersion près de la bande.','Faible longueur de mesure.']], [67,172,176]),
 p('Ces trois voies complètent le pH et la température. Leur intérêt est de réunir plusieurs observations pour mieux suivre l’évolution de l’installation.')])
page('Affichage, alarme et carte mémoire',C2,items=[
 h('II.12. L’écran LCD'),
 p('Le montage utilise un écran LCD de deux lignes de seize caractères. Il permet de lire des informations sans ouvrir la page web. L’écran présente l’état général, les valeurs et les messages utiles. Il reste donc un moyen de lecture directement près du bassin.'),
 p('L’écran est relié à l’ESP32 par le bus I²C. Cette liaison utilise deux lignes de communication, en plus de l’alimentation. Le petit réglage situé sur le module permet d’adapter le contraste pour rendre les caractères visibles.'),
 h('II.13. La LED et le buzzer'),
 p('La LED donne un signal lumineux et le buzzer produit un signal sonore. Dans le fonctionnement prévu, ils sont activés lorsqu’une mesure conduit à un état critique. Un simple avertissement reste affiché sur l’écran et sur l’interface.'),
 p('Pour éviter des changements trop rapides, l’alarme s’arrête après trois lectures consécutives qui ne sont plus critiques. Une prévision affichée ne commande pas directement cette alarme : le signal local concerne les mesures présentes.'),
 h('II.14. La carte microSD'),
 p('La microSD conserve les mesures et les fichiers nécessaires à la prévision. Son module communique avec l’ESP32 par le bus SPI. La carte doit être préparée avant les essais et insérée dans le module.'),
 table('Tableau 7 — Éléments complémentaires.',['Élément','Utilité','Liaison ou commande'],[
 ['LCD','Afficher les informations sur place.','I²C : SDA et SCL.'],
 ['LED','Signaler un état critique.','Sortie de l’ESP32 avec résistance.'],
 ['Buzzer','Produire un avertissement sonore.','Sortie commandée par le programme.'],
 ['microSD','Conserver mesures et modèles.','SPI : plusieurs lignes de communication.']], [73,170,172]),
 p('Ces éléments complètent la connexion Internet. L’utilisateur dispose ainsi d’un affichage local, d’un avertissement et d’une mémoire près du dispositif.')])
page('Branchement et réalisation pratique',C2,items=[
 h('II.15. Principaux branchements'),
 p('Le tableau regroupe les broches définies dans le programme examiné. Il sert de repère pour retrouver les connexions. Avant d’alimenter le montage, il faut vérifier le sens des modules, leur alimentation et la tension des signaux.'),
 table('Tableau 8 — Broches utilisées dans le montage.',['Élément','Broche ESP32'],[
 ['pH','GPIO 32, avec adaptation de tension.'],
 ['TDS','GPIO 34.'],['Turbidité','GPIO 35, avec adaptation de tension.'],
 ['Niveau','GPIO 33.'],['Température DS18B20','GPIO 16.'],
 ['LED / buzzer','GPIO 26 / GPIO 25.'],
 ['LCD : SDA / SCL','GPIO 21 / GPIO 22.'],
 ['microSD : SCK / MISO / MOSI / CS','GPIO 18 / 19 / 23 / 5.']], [197,218]),
 h('II.16. Adaptation des signaux'),
 p('Certains capteurs possèdent une carte alimentée en 5 V alors que l’ESP32 attend des signaux de 3,3 V au maximum. Des résistances peuvent réduire une tension avant sa lecture. Le principe du branchement pH est présenté en annexe. Le module LCD demande également une vérification des niveaux de ses lignes de communication.'),
 h('II.17. Montage sur plaque d’essai'),
 p('La plaque d’essai facilite la connexion des fils et les changements pendant le développement. Elle permet de tester les composants progressivement. Il est préférable de vérifier une voie avant d’ajouter la suivante, afin de retrouver plus facilement l’origine d’un problème.'),
 p('Les cartes et les contacts doivent rester à l’écart de l’eau. Les fils doivent être repérés et les sondes maintenues dans une position stable. Le montage photographié au chapitre IV montre l’organisation obtenue pendant les essais.'),
 h('II.18. Conclusion du chapitre'),
 p('Le matériel réunit les moyens de mesure, de traitement, d’affichage et d’enregistrement. Le prochain chapitre explique les programmes et le réseau qui relient ce montage à l’utilisateur.')])

C3='Chapitre III — Technologies, réseau et interface web'
page('Les technologies du projet',C3,'chapter',[
 p('Ce chapitre présente les outils utilisés dans les programmes et dans la communication. Chaque technologie est expliquée à partir de son utilité dans AQuaQuality.'),
 h('III.1. Organisation de la partie logicielle'),
 p('La partie logicielle comprend le programme de l’ESP32, le programme du serveur et la page web. Le premier agit sur le matériel. Le deuxième reçoit et conserve les données. Le troisième présente les informations à l’utilisateur.'),
 table('Tableau 9 — Technologies utilisées et rôles.',['Technologie','Utilisation dans AQuaQuality'],[
 ['Arduino et C++','Programmer l’ESP32 et les composants.'],
 ['Wi-Fi','Relier le dispositif au point d’accès réseau.'],
 ['MQTT / Mosquitto','Échanger les messages à travers un service central.'],
 ['Node.js / TypeScript / Fastify','Réaliser le programme du serveur et ses points d’accès.'],
 ['MongoDB','Conserver les données reçues.'],
 ['HTML / CSS / JavaScript','Construire la page web et ses interactions.'],
 ['Python','Préparer les modèles de prévision sur ordinateur.']], [133,282]),
 h('III.2. Comment ces outils travaillent ensemble'),
 p('L’ESP32 lit par exemple une température puis envoie un message. Le serveur reçoit ce message et conserve les informations. La page web demande les valeurs et les affiche dans une carte ou dans un graphique.'),
 p('Chaque partie possède ainsi un rôle précis. Cette organisation facilite la réalisation du projet : le montage peut être vérifié séparément de la page web, puis les deux sont reliés par les échanges réseau.')])
page('Le programme de l’ESP32',C3,items=[
 h('III.3. Programmation avec Arduino et C++'),
 p('Le programme de l’ESP32 est écrit en C++ avec les outils Arduino. Il contient les instructions qui permettent d’utiliser les capteurs, l’écran, la carte mémoire et le réseau. Des bibliothèques apportent les fonctions de communication avec certains composants.'),
 p('Au démarrage, le programme prépare les broches et recherche les périphériques. Il tente de lire la carte SD, initialise l’affichage et lance la connexion Wi-Fi. Il recherche également l’heure, nécessaire pour dater correctement les mesures.'),
 h('III.4. Lecture régulière des mesures'),
 p('Après le démarrage, le programme répète un cycle. Il lit les capteurs, transforme leurs signaux, détermine l’état de l’eau et actualise l’affichage. Lorsque les conditions nécessaires sont réunies, il enregistre et transmet les résultats.'),
 p('Dans la configuration d’essai examinée, une lecture est réalisée toutes les dix secondes. Une période plus longue peut être choisie pour une utilisation prolongée. Le choix de cette durée dépend du suivi recherché et du volume de données que l’on souhaite conserver.'),
 h('III.5. Organisation des données'),
 p('Une mesure ne se limite pas à un nombre. Le programme doit aussi connaître le paramètre concerné, son unité, sa date et son état. Par exemple, une température de 24 °C n’a de sens que si l’on sait quand elle a été relevée.'),
 p('Lorsque le capteur ne fournit pas une lecture utilisable, le système doit indiquer le problème. Il ne faut pas confondre une valeur absente avec une valeur normale. Les messages servent donc à transmettre aussi bien les résultats que les informations de fonctionnement.'),
 h('III.6. La couche d’edge computing'),
 p('L’edge computing signifie que le traitement est réalisé près des capteurs. Dans AQuaQuality, l’ESP32 assure deux fonctions : la décision avec la logique floue et la prévision avec Random Forest. La première indique l’état actuel de l’eau ; la seconde estime les valeurs futures à partir de l’historique.'),
 p('Ces deux calculs sont effectués sur l’ESP32. Les modèles Random Forest sont préparés sur ordinateur, puis placés sur la microSD. Le dispositif commande aussi l’écran et l’alarme. Le serveur reçoit les résultats pour les conserver et les présenter.'),
 p('Cette couche permet de garder une réaction locale si le réseau est coupé. La prévision demande toutefois une carte SD et un historique utilisable. Si l’heure manque, l’affichage reste possible, mais l’enregistrement des mesures datées attend la mise à l’heure dans la version observée.')])
page('Le réseau : Wi-Fi et MQTT',C3,items=[
 h('III.7. La connexion Wi-Fi'),
 p('L’ESP32 se connecte à un point d’accès Wi-Fi à l’aide du nom du réseau et de son mot de passe. Ce point d’accès permet au dispositif de joindre le serveur. La connexion dépend donc de la couverture et de l’accès réseau disponibles sur le lieu d’installation.'),
 h('III.8. Le rôle de MQTT'),
 p('MQTT est le protocole choisi pour transporter les messages du dispositif. Il fonctionne avec un intermédiaire appelé courtier, ou broker. Dans le projet, ce rôle est assuré par Mosquitto. L’ESP32 envoie un message au courtier, qui le transmet aux programmes intéressés.'),
 fig('network-simple.png','Figure 3 — Chemin des informations à travers le réseau.',195),
 p('Les messages sont classés par sujet. Certains transportent les mesures, d’autres l’état du dispositif ou les prévisions. Des messages peuvent aussi partir vers l’ESP32 pour demander un changement de profil. Cette organisation évite de mélanger les différents échanges.'),
 h('III.9. Exemple d’un échange'),
 p('Après une lecture, l’ESP32 prépare un message contenant la température et les autres valeurs. Il l’envoie par Wi-Fi au courtier MQTT. Le serveur reçoit les informations puis les met à disposition de l’interface. La communication permet aussi de savoir si le dispositif répond encore.'),
 h('III.10. En cas de coupure'),
 p('La page distante peut devenir inaccessible ou afficher des données anciennes si le réseau est coupé. L’écran local conserve alors son intérêt. Le dispositif prévoit aussi une attente des messages non transmis. Les échanges doivent être protégés dans une installation durable ; la connexion d’essai observée ne suffit pas à démontrer cette protection.')])
page('Serveur et base de données',C3,items=[
 h('III.11. Le rôle du serveur'),
 p('Le serveur est l’ordinateur qui reçoit les informations envoyées par le dispositif. Il permet de retrouver les données sans être connecté directement à l’ESP32. Son programme assure le lien entre les messages du montage, la base de données et l’interface web.'),
 p('AQuaQuality utilise Node.js pour exécuter ce programme. TypeScript aide à organiser le code. Fastify sert à créer les services auxquels la page web peut accéder. Pour comprendre le projet, l’essentiel est de retenir que ces outils réalisent la partie qui reçoit et distribue les informations.'),
 h('III.12. Le rôle de MongoDB'),
 p('MongoDB est la base de données choisie pour conserver les mesures reçues. Elle permet notamment de retrouver les valeurs d’une période et de construire les courbes d’historique. Sans cet enregistrement, la page serait surtout limitée aux dernières informations disponibles.'),
 table('Tableau 10 — Travail effectué sur le serveur.',['Action','Explication'],[
 ['Recevoir','Récupérer les messages envoyés par le système.'],
 ['Vérifier','Contrôler que les informations attendues sont présentes.'],
 ['Enregistrer','Conserver les mesures dans MongoDB.'],
 ['Répondre','Donner les données demandées par la page web.'],
 ['Transmettre une commande','Faire parvenir une demande au dispositif.']], [126,289]),
 h('III.13. Demandes de la page web'),
 p('La page web utilise une API, c’est-à-dire des points d’accès du programme serveur. Elle peut demander les dernières valeurs, l’historique ou la liste des profils. Les demandes web utilisent HTTP ou sa version protégée HTTPS selon la configuration.'),
 p('Le serveur conserve et transmet les prévisions reçues. Dans l’architecture du projet, leur calcul est effectué par l’ESP32. Cette répartition évite de présenter le serveur comme responsable d’un calcul réalisé sur le montage.')])
page('L’interface web et les mesures actuelles',C3,items=[
 h('III.14. Technologies de la page web'),
 p('L’interface est réalisée avec HTML, CSS et JavaScript. HTML organise les éléments de la page. CSS définit leur présentation : couleurs, tailles et espacements. JavaScript permet de demander les données et de mettre à jour l’affichage.'),
 h('III.15. Présentation de la page principale'),
 p('La page principale rassemble les informations utiles : l’état de l’eau, un indicateur général, l’alarme et les cartes de mesure. Chaque carte montre le nom du paramètre, sa valeur et son unité. Cette présentation permet une lecture rapide.'),
 fig('dashboard-overview.jpg','Figure 4 — Page principale de l’interface AQuaQuality.',240),
 p('La capture montre le type d’écran obtenu. L’utilisateur peut passer d’une vue à une autre pour consulter les courbes ou les paramètres. Lorsqu’une démonstration est active, l’indication correspondante doit être prise en compte avant d’interpréter les valeurs.'),
 h('III.16. Utilité pour l’utilisateur'),
 p('La page évite de lire les informations directement dans le programme. Elle permet de regrouper plusieurs paramètres sur un même écran et de repérer un message d’avertissement. L’utilisateur doit également vérifier que les données sont récentes et que le dispositif est connecté.')])
page('Historique et prévisions',C3,items=[
 h('III.17. Les graphiques d’historique'),
 p('L’historique représente les mesures déjà enregistrées. Il aide à voir une hausse, une baisse ou une variation répétée. Le choix d’une période permet de se concentrer sur un moment particulier et de comparer plusieurs paramètres.'),
 fig('dashboard-history.jpg','Figure 5 — Consultation de l’historique des mesures.',170),
 h('III.18. La vue des prévisions'),
 p('Une prévision est une estimation de valeurs futures. Cette vue peut aider à observer une tendance possible. Elle doit rester distincte de l’historique : une courbe passée correspond à des valeurs enregistrées, alors qu’une courbe future représente un calcul.'),
 fig('dashboard-forecast.jpg','Figure 6 — Vue des prévisions dans l’interface.',170),
 p('L’écran indique si la prévision est disponible, expérimentale ou absente. En mode démonstration, les courbes utilisent un historique d’exemple. Elles permettent de montrer la fonction et ne décrivent pas forcément ce qui va arriver à l’eau du montage.'),
 p('L’utilisateur dispose ainsi de deux lectures complémentaires : ce qui a été enregistré et ce que le programme estime pour la suite. Le principe de l’analyse et de la prévision est expliqué simplement dans le chapitre IV.')])
page('Profils, stockage et maintenance',C3,items=[
 h('III.19. Réglage du profil'),
 p('La page de paramètres permet de choisir l’environnement suivi. Le profil détermine les réglages utilisés pour interpréter les mesures. Après une demande de changement, il faut attendre que le dispositif confirme son application.'),
 fig('dashboard-settings.jpg','Figure 7 — Paramètres et entretien du dispositif.',185),
 h('III.20. Conservation des données'),
 p('Les mesures peuvent être conservées sur la microSD et dans la base du serveur. La microSD est proche de l’ESP32 ; la base est utilisée pour la consultation distante. Chaque mesure doit être accompagnée d’une date correcte pour être retrouvée dans l’historique.'),
 p('La carte mémoire contient aussi les modèles de prévision. Le programme prévoit une gestion de l’espace occupé et des messages qui n’ont pas encore été envoyés. Pour l’utilisateur, le point important est de vérifier la présence de la carte et son état de fonctionnement.'),
 h('III.21. Remplacement de l’eau'),
 p('Une commande dédiée permet de signaler le remplacement de l’eau. Cette opération remet à zéro les historiques concernés, car l’ancienne série ne représente plus la même situation. Les fichiers des modèles restent conservés. La commande doit être utilisée avec attention et son application doit être confirmée.'),
 h('III.22. Conclusion du chapitre'),
 p('L’edge computing assure le traitement sur l’ESP32. Le Wi-Fi et MQTT transportent ensuite les messages, le serveur organise les données et la page web les présente. Le chapitre suivant reprend cette chaîne dans son fonctionnement réel et présente les essais disponibles.')])

C4='Chapitre IV — Fonctionnement et essais du système'
page('Fonctionnement général',C4,'chapter',[
 p('Ce chapitre explique ce qui se passe pendant l’utilisation d’AQuaQuality. Il présente ensuite le prototype, les observations des essais et les points à améliorer.'),
 h('IV.1. Du démarrage à l’affichage'),
 p('Après la mise sous tension, l’ESP32 prépare les composants et cherche le réseau. Le programme lit ensuite les capteurs à intervalles réguliers. La couche d’edge computing utilise les valeurs sur place pour déterminer l’état affiché et l’alarme éventuelle.'),
 fig('workflow-simple.png','Figure 8 — Les étapes d’un cycle de fonctionnement.',230),
 h('IV.2. Une utilisation sur place et à distance'),
 p('Sur place, l’utilisateur lit l’écran LCD et peut entendre le buzzer lorsqu’une mesure devient critique. À distance, il ouvre la page web pour consulter les valeurs et les graphiques. Les deux moyens d’accès répondent à des situations différentes.'),
 p('L’heure et la connexion réseau ne sont pas toujours disponibles immédiatement. Dans la version observée, le diagnostic et l’écran fonctionnent avant la mise à l’heure, mais l’enregistrement des mesures datées attend cette étape. Une information absente doit donc être expliquée et ne pas être interprétée comme une mesure normale.')])
page('Présentation du prototype réalisé',C4,items=[
 h('IV.3. Le montage obtenu'),
 p('La photographie montre le prototype réalisé sur plaque d’essai. On distingue les fils de connexion, les modules et l’écran LCD. Les sondes sont reliées au montage et utilisées avec un récipient d’eau.'),
 fig('prototype.jpg','Figure 9 — Photographie du prototype AQuaQuality.',325),
 h('IV.4. Intérêt de cette réalisation'),
 p('Ce montage permet de vérifier progressivement les composants et de modifier les branchements. Il a servi à réunir les capteurs, l’affichage, le stockage et la communication. La courte vidéo fournie montre également l’ensemble sous un autre angle.'),
 p('La réalisation reste un prototype de travail. Les connexions sont accessibles et ne sont pas protégées par un boîtier. Pour une installation durable, il faudra fixer les composants, repérer les câbles et protéger les parties électroniques contre l’humidité.')])
page('Essais et observations',C4,items=[
 h('IV.5. Vérifications réalisées'),
 p('Les documents du projet comprennent des essais logiciels et des journaux du dispositif. Les essais logiciels servent à vérifier le comportement des programmes. Les journaux matériels donnent des messages sur le démarrage, les capteurs, la mémoire et la communication.'),
 table('Tableau 11 — Fonctions observées dans les documents disponibles.',['Élément','Observation'],[
 ['Démarrage de l’ESP32','Le programme démarre et indique sa configuration.'],
 ['Écran LCD','Le dispositif trouve l’écran et prépare les lignes d’affichage.'],
 ['Carte microSD','La carte est reconnue et un essai d’écriture/lecture est annoncé réussi.'],
 ['Capteurs','Le journal présente des valeurs pour les différentes voies.'],
 ['Alarme','Le journal montre une activation lors d’un état critique.'],
 ['Communication','Une connexion MQTT et des messages acceptés sont enregistrés.'],
 ['Prévision','Un calcul de démonstration est exécuté sur l’ESP32.']], [110,305]),
 h('IV.6. Ce que montrent les essais'),
 p('Ces observations montrent que plusieurs parties du montage fonctionnent ensemble. Une lecture peut être suivie d’un état critique, d’un affichage, d’une écriture sur carte mémoire et d’un envoi de message. Le calcul prédictif observé prend moins d’une seconde dans les deux passages relevés.'),
 p('Le fait qu’une valeur soit affichée ne prouve pas encore qu’elle est exacte. Pour vérifier la précision, il faut comparer les capteurs à des valeurs de référence. De même, les photographies montrent le montage mais ne permettent pas de juger sa stabilité pendant plusieurs jours.'),
 h('IV.7. Lecture des captures web'),
 p('Les captures montrent la présentation des mesures, de l’historique, des prévisions et des réglages. Elles illustrent l’interface obtenue. Les valeurs d’une démonstration servent à montrer le fonctionnement de la page et ne sont pas présentées comme des résultats de mesure étalonnés.')])
page('Analyse de l’eau et prévision : principe simple',C4,items=[
 h('IV.8. Déterminer l’état actuel'),
 p('Pour présenter un état général, le programme regroupe les mesures et les compare aux réglages du profil. Il utilise une méthode appelée logique floue. Cette méthode permet de prendre en compte des situations intermédiaires, comme une température qui devient progressivement trop élevée.'),
 p('L’ESP32 produit un indice entre 0 et 100 ainsi que des messages sur les paramètres concernés. Ces messages sont utiles pour comprendre le résultat : par exemple, un TDS trop élevé ou un pH trop faible. Une mesure critique peut déclencher l’alarme même si d’autres paramètres sont satisfaisants.'),
 table('Tableau 12 — Signification des états affichés.',['État','Signification pour l’utilisateur'],[
 ['Normal','Les mesures suivies correspondent aux réglages du profil.'],
 ['Warning — avertissement','Un écart demande de surveiller un ou plusieurs paramètres.'],
 ['Critical — critique','Une mesure ou une combinaison de mesures demande une intervention.'],
 ['Fault — défaut','Une information nécessaire manque ou un problème de lecture est signalé.']], [111,304]),
 h('IV.9. Estimer une évolution future'),
 p('La prévision utilise une méthode appelée Random Forest, ou forêt aléatoire. En termes simples, le programme utilise plusieurs petits arbres de décision pour proposer une valeur future. Les modèles sont préparés sur ordinateur avec Python, puis placés sur la carte SD. L’ESP32 les utilise pour effectuer le calcul.'),
 p('Une prévision fondée sur les mesures du dispositif demande un historique suffisamment long et continu. Le mode de démonstration évite cette attente en utilisant des données d’exemple. Il sert à vérifier l’affichage et le calcul, mais pas à annoncer l’évolution réelle du récipient.'),
 h('IV.10. Comment lire le résultat'),
 p('Une prévision reste une estimation. Certains modèles sont encore expérimentaux et tous ne donnent pas de meilleurs résultats qu’une estimation très simple. Il faut donc consulter leur état et comparer les prévisions aux mesures qui seront réellement obtenues plus tard.')])
page('Bilan et améliorations possibles',C4,items=[
 h('IV.11. Bilan du projet'),
 p('AQuaQuality réunit plusieurs fonctions dans un même ensemble. Les capteurs fournissent les mesures, l’ESP32 les traite, le LCD les affiche et le réseau les rend accessibles sur une page web. Le projet permet ainsi de suivre le chemin complet d’une information, depuis l’eau jusqu’à l’utilisateur.'),
 table('Tableau 13 — Points obtenus et suites à prévoir.',['Point','Bilan ou amélioration'],[
 ['Montage','Composants réunis ; prévoir des connexions plus durables.'],
 ['Mesures','Lectures présentes ; vérifier la précision avec des références.'],
 ['Affichage','LCD et page web prévus pour deux usages complémentaires.'],
 ['Communication','Échanges observés ; compléter les essais sur différents réseaux.'],
 ['Prévision','Fonction démontrée ; vérifier les résultats sur des mesures réelles.'],
 ['Protection','Ajouter un boîtier et éloigner les connexions de l’eau.']], [105,310]),
 h('IV.12. Améliorer la fiabilité'),
 p('La priorité est de régler et de contrôler les capteurs. Il faut ensuite laisser fonctionner le dispositif sur une durée plus longue. Ces essais permettront de vérifier la stabilité, les coupures réseau, l’occupation de la carte mémoire et la reprise après un redémarrage.'),
 h('IV.13. Améliorer l’utilisation'),
 p('Un boîtier, des câbles repérés et une fixation des sondes rendraient le montage plus pratique. La protection des échanges et l’accès au serveur devront aussi être vérifiés avant une utilisation durable. Selon le bassin, d’autres mesures pourraient être ajoutées, par exemple l’oxygène dissous ou le chlore.'),
 h('IV.14. Conclusion du chapitre'),
 p('Les éléments disponibles montrent une réalisation fonctionnelle de plusieurs parties du système. Les prochains essais devront surtout porter sur la justesse des mesures et le fonctionnement prolongé. Cette étape permettra de mieux connaître les conditions dans lesquelles AQuaQuality peut être utilisé.')])
page('Conclusion générale et perspectives',chapter='Conclusion générale',items=[
 p('Ce projet nous a permis de réaliser AQuaQuality, un système connecté pour suivre plusieurs paramètres de l’eau. Il associe des capteurs, une carte ESP32, un écran LCD, une carte mémoire et une interface web.'),
 p('La présentation en quatre couches aide à comprendre son organisation. La perception correspond aux capteurs. Dans la couche edge, l’ESP32 prend la décision sur l’état actuel avec la logique floue et calcule les prévisions avec Random Forest. Le réseau transporte les résultats grâce au Wi-Fi et à MQTT. L’application les conserve et les présente à l’utilisateur.'),
 p('Le matériel permet de lire le pH, la température, le TDS, la turbidité et le niveau près de la sonde. L’ESP32 commande également l’écran et les avertisseurs. Le serveur et la base MongoDB permettent de retrouver les informations dans la page web.'),
 p('L’interface rassemble les mesures actuelles, les courbes d’historique, les prévisions et les réglages. Les profils permettent d’adapter la lecture des résultats à différents environnements. L’affichage local complète cette consultation à distance.'),
 p('Les essais disponibles montrent que plusieurs fonctions ont été réunies et mises en marche. Ils ne suffisent cependant pas à garantir la précision des capteurs. Les prévisions de démonstration doivent aussi être distinguées des prévisions fondées sur une longue période de mesures réelles.'),
 p('Les prochaines étapes sont donc le réglage des capteurs, les essais prolongés et l’amélioration du montage. Un boîtier et des connexions plus solides faciliteraient une installation durable. Les tests du réseau et de la protection des échanges devront compléter ce travail.'),
 p('La réalisation de ce projet nous a permis de travailler ensemble sur l’électronique, la programmation et le réseau. Elle montre comment plusieurs technologies peuvent être réunies pour répondre à un besoin concret. AQuaQuality constitue une base qui pourra être améliorée au fil des essais.')])
page('Annexe A — Repères de branchement',chapter='Annexes',items=[
 h('A.1. Comprendre l’adaptation de tension'),
 p('La sortie d’un module peut fournir une tension supérieure à celle admise par l’ESP32. Le montage utilise alors une adaptation avant la lecture. La figure donne le principe retenu pour la voie pH. Elle complète le tableau de branchement du chapitre II.'),
 fig('ph-divider.png','Figure 10 — Exemple de branchement pour la voie pH.',215),
 h('A.2. Points à vérifier'),
 table('Tableau 14 — Vérifications avant la mise sous tension.',['Point','Vérification'],[
 ['Alimentation','Identifier la tension nécessaire à chaque module.'],
 ['Masse','Relier correctement les masses des éléments concernés.'],
 ['Signal analogique','Contrôler la tension qui arrive sur l’ESP32.'],
 ['LCD','Vérifier alimentation, lignes I²C et contraste.'],
 ['Carte microSD','Vérifier le sens, les broches et la préparation de la carte.'],
 ['Parties humides','Maintenir les cartes et les connexions au sec.']], [104,311]),
 p('Ces contrôles facilitent la recherche d’un problème. Il est préférable de vérifier chaque connexion avant l’alimentation plutôt que de modifier le montage pendant son fonctionnement.')])
page('Annexe B — Guide d’utilisation',chapter='Annexes',items=[
 h('B.1. Préparer le système'),
 p('Installer les sondes dans le récipient sans mouiller les cartes. Vérifier les connexions et insérer la microSD préparée. Alimenter ensuite le montage et observer l’écran de démarrage. Les identifiants du réseau doivent avoir été configurés dans le programme.'),
 h('B.2. Consulter les mesures'),
 p('Attendre les premières lectures et vérifier que l’écran présente des informations. Ouvrir l’adresse de l’interface dans un navigateur. Contrôler le profil sélectionné et la date des dernières données. Une mesure ancienne ne doit pas être confondue avec une nouvelle lecture.'),
 h('B.3. Comprendre un avertissement'),
 p('Lire le nom du paramètre signalé. Vérifier d’abord la sonde et son branchement, puis observer l’installation. L’état affiché dépend à la fois des mesures et du profil choisi. Un défaut de lecture demande une vérification du matériel et ne signifie pas automatiquement que l’eau a changé.'),
 h('B.4. Lire l’historique et les prévisions'),
 p('L’historique montre les valeurs enregistrées. La prévision estime des valeurs futures et peut être absente si les données nécessaires ne sont pas disponibles. Lorsqu’un mode de démonstration est indiqué, les courbes sont présentées à titre d’exemple.'),
 h('B.5. Après un remplacement de l’eau'),
 p('Utiliser la commande dédiée uniquement lorsque l’eau a réellement été remplacée et que la remise à zéro est souhaitée. Vérifier ensuite la confirmation. Le système doit reconstruire l’historique nécessaire à une nouvelle prévision réelle.'),
 h('B.6. Entretenir le montage'),
 p('Nettoyer les sondes selon leurs indications, contrôler les câbles et vérifier régulièrement la carte mémoire. Avant toute modification du branchement, couper l’alimentation. Conserver les parties électroniques à l’abri de l’eau.')])
page('Annexe C — Essais à poursuivre',chapter='Annexes',items=[
 h('C.1. Vérifier les capteurs'),
 p('Pour connaître la précision du système, il faut comparer ses mesures à des références. Les solutions tampons servent au pH, un thermomètre de référence à la température et des solutions adaptées aux autres voies. Les résultats doivent être notés avec la date et les conditions de mesure.'),
 table('Tableau 15 — Essais complémentaires proposés.',['Essai','But'],[
 ['Comparer les mesures','Savoir si les valeurs correspondent aux références.'],
 ['Laisser fonctionner plusieurs jours','Observer la stabilité et construire un historique réel.'],
 ['Couper puis rétablir le réseau','Vérifier le fonctionnement local et le retour de la communication.'],
 ['Redémarrer le montage','Vérifier la reprise de l’affichage et de l’enregistrement.'],
 ['Changer de profil','Vérifier que le réglage demandé est appliqué.'],
 ['Comparer prévision et mesure future','Voir si l’estimation est utile sur l’eau réellement suivie.']], [151,264]),
 h('C.2. Noter les observations'),
 p('Pour chaque essai, noter ce qui a été fait, ce qui était attendu et ce qui s’est produit. Une photographie, une capture ou un extrait de journal peut accompagner la fiche. Cette méthode aide à retrouver les problèmes et à suivre les améliorations.'),
 h('C.3. Préparer une utilisation prolongée'),
 p('Après ces essais, un montage protégé et mieux fixé pourra être préparé. Il faudra aussi vérifier l’accès au serveur et la protection des échanges. Les essais de cette annexe représentent la suite proposée au projet ; ils ne sont pas présentés comme déjà tous réalisés.'),
 p('L’objectif de cette étape est simple : s’assurer que les mesures sont utiles, que les données restent accessibles et que le dispositif se comporte correctement dans les situations courantes.')])

assert len(PAGES)==34,len(PAGES)
