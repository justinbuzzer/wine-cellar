// Reference lists for keying in wines: where appellations are, and which grapes are
// white or red. Used only where your own wines and notes don't already say (your
// spellings always win), so a new appellation still fills in its country and region.
// Country and region names follow the workbook's style ("USA", "UK", "Rhone Valley").

/** Country → region → appellations ("|"-separated). Region "" = anywhere in the country. */
export const APPELLATIONS: Record<string, Record<string, string>> = {
  France: {
    "": "Vin de France",
    Burgundy:
      "Bourgogne|Bourgogne Aligoté|Bourgogne Passe-Tout-Grains|Bourgogne Côte d'Or|Bourgogne Côte Chalonnaise|Bourgogne Hautes-Côtes de Nuits|Bourgogne Hautes-Côtes de Beaune|Hautes-Côtes de Nuits|Hautes-Côtes de Beaune|Coteaux Bourguignons|Crémant de Bourgogne|Chablis|Petit Chablis|Chablis Premier Cru|Chablis Grand Cru|Irancy|Saint-Bris|Côte d'Auxerre|Vézelay|Côte d'Or|Côte de Nuits|Marsannay|Fixin|Gevrey-Chambertin|Morey-Saint-Denis|Chambolle-Musigny|Vougeot|Clos de Vougeot|Vosne-Romanée|Nuits-Saint-Georges|Côte de Nuits-Villages|Chambertin|Chambertin-Clos de Bèze|Charmes-Chambertin|Mazoyères-Chambertin|Griotte-Chambertin|Chapelle-Chambertin|Latricières-Chambertin|Mazis-Chambertin|Ruchottes-Chambertin|Clos de la Roche|Clos Saint-Denis|Clos des Lambrays|Clos de Tart|Bonnes-Mares|Musigny|Échezeaux|Grands-Échezeaux|Richebourg|Romanée-Conti|La Romanée|La Tâche|Romanée-Saint-Vivant|La Grande Rue|Côte de Beaune|Côte de Beaune-Villages|Ladoix|Aloxe-Corton|Pernand-Vergelesses|Corton|Corton-Charlemagne|Savigny-lès-Beaune|Chorey-lès-Beaune|Beaune|Pommard|Volnay|Monthélie|Auxey-Duresses|Saint-Romain|Meursault|Blagny|Puligny-Montrachet|Chassagne-Montrachet|Montrachet|Chevalier-Montrachet|Bâtard-Montrachet|Bienvenues-Bâtard-Montrachet|Criots-Bâtard-Montrachet|Saint-Aubin|Santenay|Maranges|Côte Chalonnaise|Bouzeron|Rully|Mercurey|Givry|Montagny|Mâconnais|Mâcon|Mâcon-Villages|Viré-Clessé|Saint-Véran|Pouilly-Fuissé|Pouilly-Vinzelles|Pouilly-Loché",
    Beaujolais:
      "Beaujolais|Beaujolais-Villages|Beaujolais Nouveau|Brouilly|Côte de Brouilly|Régnié|Morgon|Chiroubles|Fleurie|Moulin-à-Vent|Chénas|Juliénas|Saint-Amour|Coteaux du Lyonnais",
    Bordeaux:
      "Bordeaux|Bordeaux Supérieur|Crémant de Bordeaux|Médoc|Haut-Médoc|Saint-Estèphe|Pauillac|Saint-Julien|Margaux|Listrac-Médoc|Moulis-en-Médoc|Graves|Pessac-Léognan|Sauternes|Barsac|Cérons|Loupiac|Cadillac|Sainte-Croix-du-Mont|Entre-Deux-Mers|Saint-Émilion|Saint-Émilion Grand Cru|Pomerol|Lalande-de-Pomerol|Fronsac|Canon-Fronsac|Montagne-Saint-Émilion|Lussac-Saint-Émilion|Puisseguin-Saint-Émilion|Saint-Georges-Saint-Émilion|Castillon Côtes de Bordeaux|Côtes de Castillon|Francs Côtes de Bordeaux|Blaye Côtes de Bordeaux|Côtes de Bourg|Cadillac Côtes de Bordeaux",
    Champagne:
      "Champagne|Montagne de Reims|Vallée de la Marne|Côte des Blancs|Côte de Sézanne|Côte des Bar|Coteaux Champenois|Rosé des Riceys|Aÿ|Bouzy|Ambonnay|Verzenay|Verzy|Cramant|Avize|Le Mesnil-sur-Oger|Oger|Vertus|Épernay|Reims",
    "Rhone Valley":
      "Côtes du Rhône|Côtes du Rhône Villages|Côte-Rôtie|Condrieu|Château-Grillet|Saint-Joseph|Crozes-Hermitage|Hermitage|Cornas|Saint-Péray|Collines Rhodaniennes|Châteauneuf-du-Pape|Gigondas|Vacqueyras|Rasteau|Cairanne|Vinsobres|Lirac|Tavel|Beaumes-de-Venise|Muscat de Beaumes-de-Venise|Ventoux|Luberon|Costières de Nîmes|Grignan-les-Adhémar|Côtes du Vivarais|Clairette de Die|Plan de Dieu|Visan|Sablet|Séguret",
    "Loire Valley":
      "Muscadet|Muscadet Sèvre et Maine|Anjou|Anjou Villages|Rosé d'Anjou|Cabernet d'Anjou|Savennières|Coulée de Serrant|Roche aux Moines|Coteaux du Layon|Quarts de Chaume|Bonnezeaux|Coteaux de l'Aubance|Saumur|Saumur-Champigny|Crémant de Loire|Chinon|Bourgueil|Saint-Nicolas-de-Bourgueil|Vouvray|Montlouis-sur-Loire|Touraine|Touraine-Amboise|Cheverny|Cour-Cheverny|Jasnières|Coteaux du Loir|Valençay|Reuilly|Quincy|Menetou-Salon|Sancerre|Pouilly-Fumé|Pouilly-sur-Loire|Coteaux du Giennois|Saint-Pourçain|Côte Roannaise|Val de Loire",
    Alsace: "Alsace|Alsace Grand Cru|Crémant d'Alsace",
    Jura: "Côtes du Jura|Arbois|Arbois Pupillin|L'Étoile|Château-Chalon|Crémant du Jura|Macvin du Jura",
    Savoie: "Savoie|Vin de Savoie|Roussette de Savoie|Seyssel|Chignin|Chignin-Bergeron|Apremont|Abymes|Jongieux|Arbin|Crépy|Bugey|Pays d'Allobrogie",
    "Languedoc-Roussillon":
      "Languedoc|Minervois|Minervois-La Livinière|Corbières|Boutenac|Fitou|Faugères|Saint-Chinian|Pic Saint-Loup|Terrasses du Larzac|Montpeyroux|Picpoul de Pinet|La Clape|Limoux|Crémant de Limoux|Blanquette de Limoux|Cabardès|Malepère|Grès de Montpellier|Pézenas|Clairette du Languedoc|Saint-Guilhem-le-Désert|Côtes du Roussillon|Côtes du Roussillon Villages|Collioure|Banyuls|Maury|Rivesaltes|Muscat de Rivesaltes|Côtes Catalanes|Pays d'Oc|Pays d'Hérault",
    Provence: "Provence|Bandol|Cassis|Bellet|Palette|Côtes de Provence|Coteaux d'Aix-en-Provence|Les Baux-de-Provence|Coteaux Varois|Méditerranée",
    Corsica: "Corse|Vin de Corse|Ajaccio|Patrimonio|Muscat du Cap Corse",
    "South West France":
      "Cahors|Madiran|Pacherenc du Vic-Bilh|Jurançon|Irouléguy|Gaillac|Fronton|Marcillac|Bergerac|Pécharmant|Monbazillac|Buzet|Côtes de Gascogne|Saint-Mont|Saussignac|Côtes de Duras|Béarn",
    Auvergne: "Auvergne|Côtes d'Auvergne",
  },
  Italy: {
    "": "Vino da Tavola|Vino d'Italia",
    Piedmont:
      "Piemonte|Barolo|Barbaresco|Roero|Roero Arneis|Langhe|Langhe Nebbiolo|Nebbiolo d'Alba|Barbera d'Alba|Barbera d'Asti|Nizza|Dolcetto d'Alba|Dogliani|Diano d'Alba|Gattinara|Ghemme|Boca|Bramaterra|Lessona|Carema|Gavi|Moscato d'Asti|Asti|Alta Langa|Grignolino d'Asti|Ruchè di Castagnole Monferrato|Freisa d'Asti|Verduno Pelaverga|Colli Tortonesi|Erbaluce di Caluso|Monferrato",
    Tuscany:
      "Toscana|Chianti|Chianti Classico|Chianti Rufina|Chianti Colli Senesi|Brunello di Montalcino|Rosso di Montalcino|Montalcino|Sant'Antimo|Vino Nobile di Montepulciano|Rosso di Montepulciano|Bolgheri|Bolgheri Sassicaia|Morellino di Scansano|Carmignano|Vernaccia di San Gimignano|Montecucco|Maremma Toscana|Colline Lucchesi|Suvereto|Val di Cornia",
    Veneto:
      "Veneto|Valpolicella|Valpolicella Classico|Valpolicella Ripasso|Amarone della Valpolicella|Recioto della Valpolicella|Soave|Soave Classico|Recioto di Soave|Bardolino|Custoza|Lugana|Prosecco|Conegliano Valdobbiadene Prosecco|Valdobbiadene|Asolo Prosecco|Colli Euganei|Breganze|Lessini Durello",
    "Friuli Venezia Giulia": "Friuli|Collio|Friuli Colli Orientali|Friuli Isonzo|Friuli Grave|Carso|Ramandolo|Oslavia|Venezia Giulia",
    "Trentino-Alto Adige": "Alto Adige|Südtirol|Trentino|Trentodoc|Teroldego Rotaliano|Santa Maddalena|Lago di Caldaro|Valle Isarco|Vigneti delle Dolomiti",
    Lombardy: "Franciacorta|Valtellina|Valtellina Superiore|Sforzato di Valtellina|Oltrepò Pavese",
    "Emilia Romagna": "Lambrusco|Lambrusco di Sorbara|Lambrusco Grasparossa di Castelvetro|Lambrusco Salamino di Santa Croce|Lambrusco di Modena|Colli Piacentini|Romagna Sangiovese|Albana di Romagna",
    Marche: "Marche|Verdicchio dei Castelli di Jesi|Verdicchio di Matelica|Rosso Conero|Conero|Rosso Piceno|Offida|Lacrima di Morro d'Alba",
    Umbria: "Umbria|Montefalco|Montefalco Sagrantino|Sagrantino di Montefalco|Montefalco Rosso|Orvieto|Torgiano",
    Lazio: "Lazio|Frascati|Cesanese del Piglio",
    Abruzzo: "Abruzzo|Montepulciano d'Abruzzo|Montepulciano d'Abruzzo Colline Teramane|Trebbiano d'Abruzzo|Cerasuolo d'Abruzzo",
    Campania: "Campania|Taurasi|Fiano di Avellino|Greco di Tufo|Irpinia|Falerno del Massico|Aglianico del Taburno|Campi Flegrei|Costa d'Amalfi|Ischia|Vesuvio|Lacryma Christi|Sannio",
    Puglia: "Puglia|Primitivo di Manduria|Salice Salentino|Castel del Monte|Gioia del Colle|Salento|Brindisi|Nardò",
    Basilicata: "Aglianico del Vulture",
    Calabria: "Cirò",
    Sicily: "Sicilia|Etna|Etna Rosso|Etna Bianco|Cerasuolo di Vittoria|Vittoria|Faro|Marsala|Pantelleria|Passito di Pantelleria|Terre Siciliane|Noto|Menfi|Contea di Sclafani|Salina|Malvasia delle Lipari",
    Sardinia: "Sardegna|Cannonau di Sardegna|Vermentino di Gallura|Vermentino di Sardegna|Carignano del Sulcis|Vernaccia di Oristano",
    "Valle d'Aosta": "Valle d'Aosta",
    Liguria: "Liguria|Cinque Terre|Riviera Ligure di Ponente|Colli di Luni",
  },
  Spain: {
    "": "Vino de España",
    Rioja: "Rioja|Rioja Alta|Rioja Alavesa|Rioja Oriental",
    "Ribera del Duero": "Ribera del Duero",
    "Castilla y León": "Toro|Rueda|Cigales|Arlanza|Arribes|Tierra de León|Sierra de Salamanca|Castilla y León",
    Bierzo: "Bierzo",
    Catalunya: "Priorat|Montsant|Penedès|Cava|Corpinnat|Clàssic Penedès|Conca de Barberà|Costers del Segre|Terra Alta|Empordà|Pla de Bages|Alella|Tarragona|Catalunya",
    Galicia: "Rías Baixas|Ribeira Sacra|Ribeiro|Valdeorras|Monterrei",
    Jerez: "Jerez|Jerez-Xérès-Sherry|Manzanilla-Sanlúcar de Barrameda|Sanlúcar de Barrameda|El Puerto de Santa María",
    Andalucia: "Montilla-Moriles|Málaga|Sierras de Málaga",
    Navarra: "Navarra",
    Aragon: "Calatayud|Campo de Borja|Cariñena|Somontano|Valdejalón",
    Madrid: "Vinos de Madrid|Sierra de Gredos",
    "Castilla-La Mancha": "La Mancha|Manchuela|Méntrida|Almansa|Valdepeñas|Uclés",
    Valencia: "Valencia|Alicante|Utiel-Requena",
    Murcia: "Jumilla|Yecla|Bullas",
    "Canary Islands": "Islas Canarias|Tenerife|Valle de la Orotava|Tacoronte-Acentejo|Ycoden-Daute-Isora|Abona|Valle de Güímar|Lanzarote|La Palma|Gran Canaria|El Hierro|La Gomera",
    "Basque Country": "Getariako Txakolina|Bizkaiko Txakolina|Arabako Txakolina|Txakoli",
    Mallorca: "Binissalem|Pla i Llevant|Mallorca",
  },
  Portugal: {
    Douro: "Douro|Douro Valley|Porto",
    "Vinho Verde": "Vinho Verde|Monção e Melgaço|Minho",
    "Dão": "Dão",
    Bairrada: "Bairrada",
    Alentejo: "Alentejo",
    Lisboa: "Lisboa|Colares|Bucelas|Alenquer",
    Tejo: "Tejo",
    "Setúbal": "Setúbal|Palmela|Península de Setúbal",
    Madeira: "Madeira",
    Azores: "Açores|Pico",
    Beiras: "Beiras|Beira Interior",
  },
  Germany: {
    Mosel: "Mosel|Saar|Ruwer",
    Rheingau: "Rheingau",
    Rheinhessen: "Rheinhessen",
    Nahe: "Nahe",
    Pfalz: "Pfalz",
    Baden: "Baden",
    Franken: "Franken",
    "Württemberg": "Württemberg",
    Ahr: "Ahr",
    Mittelrhein: "Mittelrhein",
    Sachsen: "Sachsen",
    "Saale-Unstrut": "Saale-Unstrut",
  },
  Austria: {
    "Niederösterreich": "Niederösterreich|Wachau|Kamptal|Kremstal|Traisental|Wagram|Weinviertel|Carnuntum|Thermenregion",
    Burgenland: "Burgenland|Mittelburgenland|Neusiedlersee|Leithaberg|Eisenberg|Rosalia|Rust",
    Steiermark: "Steiermark|Südsteiermark|Vulkanland Steiermark|Weststeiermark",
    Wien: "Wien|Wiener Gemischter Satz",
  },
  Switzerland: {
    Valais: "Valais",
    Vaud: "Vaud|Lavaux|Dézaley|Chablais|La Côte",
    Geneva: "Geneva",
    "Neuchâtel": "Neuchâtel",
    Ticino: "Ticino",
    "Graubünden": "Graubünden",
  },
  Hungary: {
    Tokaj: "Tokaj|Tokaji",
    Balaton: "Balaton|Badacsony|Somló",
    Eger: "Eger|Egri Bikavér",
    "Villány": "Villány",
    "Szekszárd": "Szekszárd",
  },
  Greece: {
    Santorini: "Santorini",
    Macedonia: "Naoussa|Amyndeon|Drama|Goumenissa|Epanomi",
    Peloponnese: "Peloponnese|Nemea|Mantinia|Patras|Lakonia",
    Crete: "Crete|Sitia|Dafnes|Peza",
    Thessaly: "Rapsani|Tyrnavos",
    "Ionian Islands": "Robola of Cephalonia|Cephalonia",
  },
  Lebanon: { "Bekaa Valley": "Bekaa Valley", Batroun: "Batroun", "Mount Lebanon": "Mount Lebanon" },
  Georgia: { Kakheti: "Kakheti|Tsinandali|Mukuzani|Kindzmarauli|Gremi|Napareuli|Teliani", Imereti: "Imereti", Kartli: "Kartli" },
  Slovenia: { "Goriška Brda": "Goriška Brda|Brda", "Vipava Valley": "Vipava Valley|Vipava", Kras: "Kras", "Štajerska": "Štajerska" },
  Croatia: { Dalmatia: "Hvar|Pelješac|Dingač|Korčula", Slavonia: "Slavonia|Kutjevo", Istria: "Istria" },
  USA: {
    California:
      "California|Napa Valley|Oakville|Rutherford|Stags Leap District|Yountville|St. Helena|Calistoga|Howell Mountain|Mount Veeder|Spring Mountain District|Diamond Mountain District|Atlas Peak|Coombsville|Oak Knoll District|Carneros|Los Carneros|Sonoma County|Sonoma Coast|Fort Ross-Seaview|West Sonoma Coast|Russian River Valley|Sonoma Valley|Sonoma Mountain|Moon Mountain District|Alexander Valley|Dry Creek Valley|Knights Valley|Chalk Hill|Green Valley|Anderson Valley|Mendocino|Mendocino County|Santa Cruz Mountains|Monterey|Santa Lucia Highlands|Chalone|Carmel Valley|Arroyo Seco|Paso Robles|Adelaida District|Edna Valley|Arroyo Grande Valley|San Luis Obispo Coast|Santa Maria Valley|Sta. Rita Hills|Santa Ynez Valley|Ballard Canyon|Happy Canyon|Santa Barbara County|Central Coast|North Coast|Lodi|Sierra Foothills|El Dorado|Amador County|Livermore Valley|Lake County|Cucamonga Valley|Temecula Valley",
    Oregon:
      "Oregon|Willamette Valley|Dundee Hills|Eola-Amity Hills|Chehalem Mountains|Ribbon Ridge|Yamhill-Carlton|McMinnville|Van Duzer Corridor|Laurelwood District|Tualatin Hills|Umpqua Valley|Rogue Valley|Applegate Valley|Southern Oregon",
    Washington: "Washington|Columbia Valley|Walla Walla Valley|Yakima Valley|Red Mountain|Horse Heaven Hills|Wahluke Slope|Rattlesnake Hills|Ancient Lakes",
    "New York": "New York|Finger Lakes|Long Island|North Fork|Hudson River Region",
  },
  Canada: {
    Ontario: "Ontario|Niagara Peninsula|Niagara|Niagara-on-the-Lake|Twenty Mile Bench|Beamsville Bench|Prince Edward County",
    "British Columbia": "British Columbia|Okanagan Valley|South Okanagan|Similkameen Valley|Naramata Bench",
  },
  Australia: {
    "South Australia":
      "South Australia|Barossa|Barossa Valley|Eden Valley|Clare Valley|McLaren Vale|Adelaide Hills|Coonawarra|Langhorne Creek|Padthaway|Wrattonbully|Fleurieu|Riverland|Kangaroo Island|Limestone Coast|Mount Benson|Robe",
    Victoria:
      "Victoria|Yarra Valley|Mornington Peninsula|Geelong|Macedon Ranges|Heathcote|Bendigo|Beechworth|Rutherglen|Grampians|Pyrenees|Gippsland|King Valley|Sunbury|Henty|Alpine Valleys|Goulburn Valley",
    "New South Wales": "New South Wales|Hunter Valley|Mudgee|Orange|Canberra District|Tumbarumba|Riverina|Hilltops",
    "Western Australia": "Western Australia|Margaret River|Great Southern|Frankland River|Mount Barker|Denmark|Pemberton|Geographe|Swan Valley|Porongurup",
    Tasmania: "Tasmania|Tamar Valley|Coal River Valley|Derwent Valley|Huon Valley",
    Queensland: "Granite Belt",
    "South Eastern Australia": "South Eastern Australia",
  },
  "New Zealand": {
    Marlborough: "Marlborough|Wairau Valley|Awatere Valley|Southern Valleys",
    "Central Otago": "Central Otago|Bannockburn|Gibbston|Cromwell|Wanaka|Alexandra",
    "Hawke's Bay": "Hawke's Bay|Gimblett Gravels|Bridge Pa Triangle|Te Awanga",
    Wairarapa: "Wairarapa|Martinborough|Gladstone",
    Canterbury: "Canterbury|North Canterbury|Waipara|Waipara Valley",
    Nelson: "Nelson|Moutere",
    Auckland: "Auckland|Kumeu|Waiheke Island|Matakana",
    Gisborne: "Gisborne",
  },
  "South Africa": {
    "Western Cape":
      "Western Cape|Coastal Region|Cape South Coast|Stellenbosch|Simonsberg-Stellenbosch|Helderberg|Polkadraai Hills|Swartland|Franschhoek|Paarl|Constantia|Elgin|Walker Bay|Hemel-en-Aarde|Hemel-en-Aarde Ridge|Upper Hemel-en-Aarde Valley|Bot River|Tulbagh|Robertson|Durbanville|Darling|Elim|Cape Agulhas|Citrusdal Mountain|Piekenierskloof|Cederberg|Breedekloof",
  },
  Chile: {
    Aconcagua: "Aconcagua Valley|Casablanca Valley|San Antonio Valley|Leyda Valley",
    "Central Valley": "Central Valley|Maipo Valley|Cachapoal Valley|Rapel Valley|Colchagua Valley|Apalta|Curicó Valley|Maule Valley|Empedrado|Cauquenes",
    "Southern Chile": "Itata|Itata Valley|Bío-Bío Valley|Malleco Valley|Valle del Malleco",
    Coquimbo: "Elqui Valley|Limarí Valley",
  },
  Argentina: {
    Mendoza: "Mendoza|Luján de Cuyo|Maipú|Uco Valley|Tupungato|Tunuyán|San Carlos|Gualtallary|Paraje Altamira|Agrelo|Vista Flores",
    Salta: "Salta|Cafayate|Calchaquí Valley|Valle Calchaquí",
    Patagonia: "Patagonia|Río Negro|Neuquén|Chubut",
    "San Juan": "San Juan|Pedernal Valley",
  },
  Uruguay: { Canelones: "Canelones", Maldonado: "Maldonado|Garzón" },
  UK: { "South England": "Sussex|West Sussex|East Sussex|Kent|Hampshire|Surrey Hills|Dorset|Cornwall|Essex|Oxfordshire" },
  Japan: { Yamanashi: "Yamanashi", Nagano: "Nagano", Hokkaido: "Hokkaido|Yoichi" },
  China: { Ningxia: "Ningxia|Helan Mountain", Yunnan: "Yunnan|Shangri-La", Xinjiang: "Xinjiang|Turpan Valley", Shandong: "Shandong|Penglai" },
  Israel: { Galilee: "Galilee|Upper Galilee", "Golan Heights": "Golan Heights", "Judean Hills": "Judean Hills" },
  Brazil: { "Serra Gaúcha": "Serra Gaúcha|Vale dos Vinhedos" },
  Mexico: { "Baja California": "Valle de Guadalupe" },
};

/**
 * Names for the same region (the first is the usual one). In suggestions each region
 * shows once, in the spelling you use most.
 */
export const REGION_SPELLINGS: string[][] = [
  ["Rhone Valley", "Vallée du Rhône"],
  ["South West France", "Southwest France", "Sud-Ouest"],
  ["Corsica", "Corse"],
  ["Piedmont", "Piemonte"],
  ["Lombardy", "Lombardia"],
  ["Sicily", "Sicilia"],
  ["Tuscany", "Toscana"],
  ["Puglia", "Apulia"],
  ["Sardinia", "Sardegna"],
  ["Alto Adige", "Südtirol"],
  ["Catalunya", "Catalonia", "Cataluña"],
  ["Jerez", "Jerez-Xérès-Sherry", "Sherry"],
  ["Basque Country", "Basque", "País Vasco"],
  ["Canary Islands", "Canarias", "Islas Canarias"],
  ["Andalucia", "Andalucía"],
  ["Douro", "Douro Valley"],
  ["Vinho Verde", "Minho"],
  ["Niederösterreich", "Lower Austria"],
  ["Steiermark", "Styria"],
  ["Wien", "Vienna"],
  ["Tokaj", "Tokaji"],
  ["Peloponnese", "Peloponnisos"],
  ["Bekaa Valley", "Beqaa Valley"],
  ["Aconcagua", "Aconcagua Valley"],
  ["Central Valley", "Valle Central"],
  ["South Eastern Australia", "South East Australia"],
  ["Napa Valley", "Napa"],
];

/** Misspelt regions in the workbook → the region meant. Grouped with it, never suggested. */
export const REGION_TYPOS: Record<string, string> = {
  Burgunland: "Burgenland",
  Neiderosterreich: "Niederösterreich",
  Pfaltz: "Pfalz",
  Duoro: "Douro",
  "Duoro Valley": "Douro Valley",
  Alentajo: "Alentejo",
  Campagnia: "Campania",
  Piedmonte: "Piedmont",
  "Beeka Valley": "Bekaa Valley",
  Peloponese: "Peloponnese",
  Roussilon: "Roussillon",
  "British Canada": "British Columbia",
};

/** Grapes by colour. Pink-skinned grapes made mostly into whites (Pinot Gris, Grenache Gris) count as white. */
export const GRAPES: { white: string; red: string } = {
  white:
    "Chardonnay|Sauvignon Blanc|Sauvignon Gris|Riesling|Chenin Blanc|Sémillon|Muscadelle|Viognier|Marsanne|Roussanne|Grenache Blanc|Grenache Gris|Clairette|Clairette Blanche|Clairette Rose|Bourboulenc|Picardan|Picpoul|Rolle|Vermentino|Ugni Blanc|Colombard|Gewürztraminer|Traminer|Savagnin|Pinot Gris|Pinot Grigio|Pinot Blanc|Pinot Bianco|Auxerrois|Muscat|Muscat Blanc à Petits Grains|Muscat of Alexandria|Moscato|Moscato Giallo|Moscatel|Moscatel de Alejandría|Zibibbo|Sylvaner|Silvaner|Aligoté|Melon de Bourgogne|Chasselas|Petite Arvine|Amigne|Humagne Blanche|Heida|Jacquère|Altesse|Gringet|Petit Manseng|Gros Manseng|Petit Courbu|Mauzac|Len de l'El|Arbane|Petit Meslier|Folle Blanche|Romorantin|Grüner Veltliner|Roter Veltliner|Frühroter Veltliner|Neuburger|Rotgipfler|Zierfandler|Welschriesling|Gelber Muskateller|Muskateller|Sämling|Scheurebe|Müller-Thurgau|Kerner|Bacchus|Ortega|Elbling|Weissburgunder|Grauburgunder|Furmint|Hárslevelű|Sárga Muskotály|Olaszrizling|Juhfark|Kéknyelű|Assyrtiko|Athiri|Aidani|Malagousia|Moschofilero|Roditis|Savatiano|Vidiano|Robola|Debina|Kydonitsa|Dafni|Vilana|Albariño|Alvarinho|Loureiro|Treixadura|Trajadura|Godello|Gouveio|Doña Blanca|Caíño Blanco|Torrontés|Verdejo|Viura|Macabeo|Xarel-lo|Parellada|Garnacha Blanca|Malvasía|Malvasia|Malvasia Fina|Malvasia Istriana|Malvasía Volcánica|Listán Blanco|Marmajuelo|Gual|Albillo|Albillo Mayor|Albillo Real|Palomino|Palomino Fino|Pedro Ximénez|Hondarrabi Zuri|Hondarrabi Zerratia|Maturana Blanca|Tempranillo Blanco|Airén|Arinto|Encruzado|Fernão Pires|Bical|Maria Gomes|Antão Vaz|Roupeiro|Rabigato|Viosinho|Códega do Larinho|Cerceal|Sercial|Verdelho|Boal|Avesso|Azal|Terrantez|Trebbiano|Trebbiano Toscano|Trebbiano d'Abruzzo|Procanico|Pecorino|Passerina|Verdicchio|Garganega|Glera|Durella|Cortese|Arneis|Timorasso|Erbaluce|Favorita|Nascetta|Friulano|Tocai Friulano|Ribolla Gialla|Vitovska|Picolit|Verduzzo|Fiano|Greco|Falanghina|Coda di Volpe|Biancolella|Carricante|Catarratto|Grillo|Inzolia|Grecanico|Minnella|Nuragus|Torbato|Vernaccia|Grechetto|Bombino Bianco|Manzoni Bianco|Nosiola|Rkatsiteli|Mtsvane|Kisi|Khikhvi|Tsolikouri|Chinuri|Obaideh|Merwah|Koshu|Bogdanuša|Pošip|Graševina|Malvazija|Žilavka|Rebula|Zelen|Pinela|Seyval Blanc|Vidal|Solaris",
  red:
    "Pinot Noir|Pinot Meunier|Meunier|Pinot Noir Précoce|Frühburgunder|Spätburgunder|Gamay|Cabernet Sauvignon|Cabernet Franc|Merlot|Petit Verdot|Malbec|Côt|Carménère|Syrah|Shiraz|Grenache|Grenache Noir|Garnacha|Garnacha Tinta|Garnacha Tintorera|Cannonau|Mourvèdre|Monastrell|Mataro|Cinsault|Carignan|Cariñena|Mazuelo|Carignano|Counoise|Vaccarèse|Muscardin|Terret Noir|Marselan|Caladoc|Tempranillo|Tinto Fino|Tinta de Toro|Ull de Llebre|Aragonez|Tinta Roriz|Graciano|Mencía|Bobal|Prieto Picudo|Juan García|Rufete|Brancellao|Sousón|Caíño Tinto|Caíño Longo|Merenzao|Mouratón|Listán Negro|Listán Prieto|Negramoll|Tintilla|Baboso Negro|Vijariego Negro|Castellana Negra|Moravia Agria|Sumoll|Trepat|Samsó|Moristel|Parraleta|Hondarrabi Beltza|Nebbiolo|Barbera|Dolcetto|Freisa|Grignolino|Pelaverga|Ruchè|Brachetto|Croatina|Bonarda|Vespolina|Uva Rara|Sangiovese|Canaiolo|Colorino|Ciliegiolo|Mammolo|Pugnitello|Foglia Tonda|Aleatico|Montepulciano|Aglianico|Piedirosso|Sciascinoso|Nerello Mascalese|Nerello Cappuccio|Nero d'Avola|Frappato|Perricone|Nocera|Primitivo|Zinfandel|Negroamaro|Susumaniello|Nero di Troia|Gaglioppo|Magliocco|Cesanese|Sagrantino|Corvina|Corvinone|Rondinella|Molinara|Oseleta|Teroldego|Lagrein|Schiava|Vernatsch|Marzemino|Refosco|Schioppettino|Pignolo|Lambrusco|Lambrusco di Sorbara|Lambrusco Grasparossa|Lambrusco Salamino|Bovale|Monica|Niellucciu|Sciaccarellu|Carcajolu Neru|Tannat|Fer Servadou|Négrette|Duras|Abouriou|Prunelard|Pineau d'Aunis|Grolleau|Trousseau|Poulsard|Ploussard|Mondeuse|Persan|Douce Noire|Joubertin|Chatus|Tibouren|Braquet|Folle Noire|Saint-Laurent|Zweigelt|Blaufränkisch|Kékfrankos|Kadarka|Portugieser|Dornfelder|Trollinger|Touriga Nacional|Touriga Franca|Tinta Barroca|Tinto Cão|Tinta Amarela|Tinta Francisca|Tinta Negra|Trincadeira|Baga|Castelão|Alfrocheiro|Jaen|Alicante Bouschet|Sousão|Vinhão|Ramisco|Bastardo|Agiorgitiko|Xinomavro|Limniona|Mavrodaphne|Mandilaria|Kotsifali|Liatiko|Mavrotragano|Negoska|Saperavi|Tavkveri|Shavkapito|Plavac Mali|Teran|Babić|Mavrud|Melnik|Fetească Neagră|Pinotage|País|Criolla|Mission|Negra Criolla|Petite Sirah|Durif|Cabernet Gernischt|Beichun|Muscat Bailey A|Norton|Chambourcin|Baco Noir|Maréchal Foch|Regent|Rondo",
};

/**
 * Spellings that mean one of the grapes above (the first). Your wines may use them;
 * suggestions show the usual spelling instead, so there's one option per grape.
 */
export const GRAPE_SPELLINGS: string[][] = [
  ["Mourvèdre", "Mouvedre", "Mouvèdre"],
  ["Roussanne", "Rousanne"],
  ["Garganega", "Gargenega"],
  ["Agiorgitiko", "Agiogitiko"],
  ["Welschriesling", "Welchriesling", "Welshriesling"],
  ["Rotgipfler", "Rotgiplfer"],
  ["Albillo", "Albilo"],
  ["Syrah", "Syraz"],
  ["Cabernet Sauvignon", "Cabetnet Sauvignon"],
  ["Cabernet Franc", "Cabetnet Franc"],
  ["Chardonnay", "Charonnay"],
  ["Tinta Barroca", "Tinta Barocca", "Tinta Barrocca"],
  ["Xarel-lo", "Xarel·lo", "Xarelo", "Xarello"],
  ["Petit Verdot", "Petite Verdot"],
  ["Pedro Ximénez", "Pedro Ximinez"],
  ["Mazuelo", "Manzuelo"],
  ["Fernão Pires", "Fernas Pires"],
  ["Niellucciu", "Nielucciu", "Nielluccio"],
  ["Garnacha", "Garnacho", "Ganarcha", "Garnarcho"],
  ["Cinsault", "Cinsaut"],
  ["Picpoul", "Piquepoul"],
  ["Blaufränkisch", "Blaufrankisch (Lemberger)", "Lemberger"],
  ["Listán Blanco", "Listan Blanca"],
  ["Obaideh", "Obeideh"],
  ["Inzolia", "Insolia"],
  ["Sciaccarellu", "Sciaccarello"],
];

/** Names for the same country (the first is the workbook's). */
export const COUNTRY_SPELLINGS: string[][] = [
  ["USA", "United States", "United States of America", "US"],
  ["UK", "United Kingdom", "England", "Great Britain"],
];
