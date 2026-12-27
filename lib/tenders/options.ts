export type TenderPays = "France" | "Cameroun" | "Afrique" | "Réseaux sociaux";

export type TenderDomainOption = {
  /** Mot-clé envoyé à la source de recherche (BOAMP / J360 / réseaux). */
  value: string;
  /** Libellé affiché dans la liste. */
  label: string;
};

/**
 * Domaines préconçus pour la recherche d'appels d'offres.
 * Les valeurs reprennent des mots-clés simples reconnus par BOAMP et classés
 * par catégorie sur J360.
 */
export const TENDER_DOMAIN_OPTIONS: TenderDomainOption[] = [
  { value: "agriculture", label: "Agriculture & élevage" },
  { value: "alimentation", label: "Alimentation & traiteur" },
  { value: "architecture", label: "Architecture & ingénierie" },
  { value: "assurance", label: "Assurance" },
  { value: "audit", label: "Audit & expertise" },
  { value: "banque", label: "Banque & finance" },
  { value: "climatisation", label: "Climatisation & froid" },
  { value: "communication", label: "Communication & médias" },
  { value: "conseil", label: "Études & conseil" },
  { value: "construction", label: "Construction & BTP" },
  { value: "culture", label: "Culture & tourisme" },
  { value: "cybersecurite", label: "Cybersécurité" },
  { value: "eau", label: "Eau & assainissement" },
  { value: "education", label: "Éducation" },
  { value: "energie", label: "Énergie & électricité" },
  { value: "environnement", label: "Environnement & déchets" },
  { value: "evenementiel", label: "Événementiel" },
  { value: "finance", label: "Finance & comptabilité" },
  { value: "formation", label: "Formation professionnelle" },
  { value: "fournitures", label: "Fournitures & équipements" },
  { value: "genie civil", label: "Génie civil & routes" },
  { value: "hebergement", label: "Hôtellerie & hébergement" },
  { value: "impression", label: "Impression & imprimerie" },
  { value: "industrie", label: "Industrie & équipements" },
  { value: "informatique", label: "Informatique" },
  { value: "juridique", label: "Services juridiques" },
  { value: "logistique", label: "Logistique & fret" },
  { value: "maintenance", label: "Maintenance & entretien" },
  { value: "marketing", label: "Marketing & publicité" },
  { value: "mines", label: "Mines & hydrocarbures" },
  { value: "mobilier", label: "Mobilier & aménagement" },
  { value: "nettoyage", label: "Nettoyage & hygiène" },
  { value: "numerique", label: "Numérique & logiciels" },
  { value: "recrutement", label: "Recrutement & RH" },
  { value: "renovation", label: "Rénovation & bâtiment" },
  { value: "restauration collective", label: "Restauration collective" },
  { value: "sante", label: "Santé & médical" },
  { value: "securite", label: "Sécurité & gardiennage" },
  { value: "social", label: "Action sociale" },
  { value: "solaire", label: "Solaire" },
  { value: "sports", label: "Sports & loisirs" },
  { value: "telecoms", label: "Télécoms & réseaux" },
  { value: "transport", label: "Transport & mobilité" },
  { value: "travaux", label: "Travaux" },
  { value: "urbanisme", label: "Urbanisme & immobilier" },
  { value: "vehicules", label: "Véhicules & automobile" },
];

const FRANCE_CITIES = [
  "Aix-en-Provence", "Aix-les-Bains", "Ajaccio", "Albi", "Alençon", "Alès", "Alfortville",
  "Amiens", "Angers", "Anglet", "Angoulême", "Annecy", "Annecy-le-Vieux", "Antibes", "Antony",
  "Arcachon", "Argenteuil", "Arles", "Arras", "Aubagne", "Aubervilliers", "Auch", "Aurillac",
  "Auxerre", "Avignon", "Avranches", "Basse-Terre", "Bastia", "Bayeux", "Bayonne", "Beaune",
  "Beauvais", "Belfort", "Besançon", "Béthune", "Béziers", "Biarritz", "Blagnac", "Blois",
  "Bobigny", "Bondy", "Bonifacio", "Bordeaux", "Boulogne-Billancourt", "Boulogne-sur-Mer",
  "Bourg-en-Bresse", "Bourges", "Bourgoin-Jallieu", "Brest", "Briançon", "Brignoles",
  "Brive-la-Gaillarde", "Bron", "Bruz", "Caen", "Cagnes-sur-Mer", "Cahors", "Calais",
  "Carcassonne", "Carpentras", "Castres", "Cavaillon", "Cayenne", "Cergy",
  "Châlons-en-Champagne", "Chalon-sur-Saône", "Chambéry", "Champigny-sur-Marne", "Chartres",
  "Châteauroux", "Châtellerault", "Chaumont", "Cherbourg-en-Cotentin", "Chelles", "Cholet",
  "Clermont-Ferrand", "Clichy", "Cluses", "Cognac", "Colmar", "Colomiers", "Compiègne",
  "Concarneau", "Corbeil-Essonnes", "Corte", "Courbevoie", "Créteil", "Dax", "Dieppe",
  "Digne-les-Bains", "Dijon", "Dinan", "Dole", "Douai", "Draguignan", "Dunkerque", "Échirolles",
  "Épinay-sur-Seine", "Épernay", "Épinal", "Évry-Courcouronnes", "Évreux", "Flers", "Foix",
  "Forbach", "Fort-de-France", "Fougères", "Franconville", "Fréjus", "Gap", "Garges-lès-Gonesse",
  "Grasse", "Grenoble", "Guéret", "Guingamp", "Haguenau", "Hyères", "Ivry-sur-Seine",
  "Joué-lès-Tours", "Kourou", "La Ciotat", "La Roche-sur-Yon", "La Rochelle",
  "La Seyne-sur-Mer", "Lannion", "Laon", "Lattes", "Laval", "Le Creusot", "Le Havre",
  "Le Lamentin", "Le Mans", "Le Puy-en-Velay", "Lens", "Les Abymes", "Les Sables-d'Olonne",
  "Levallois-Perret", "Lille", "Limoges", "Lisieux", "Lons-le-Saunier", "Lorient", "Lourdes",
  "Lunéville", "Lyon", "Mâcon", "Mamoudzou", "Manosque", "Mantes-la-Jolie", "Marmande",
  "Marseille", "Martigues", "Massy", "Maubeuge", "Meaux", "Melun", "Menton", "Mérignac",
  "Metz", "Meyzieu", "Millau", "Mont-de-Marsan", "Montauban", "Montbéliard", "Montbrison",
  "Montélimar", "Montluçon", "Montpellier", "Montreuil", "Morlaix", "Moulins", "Mulhouse",
  "Muret", "Nancy", "Nanterre", "Nantes", "Narbonne", "Nevers", "Nice", "Nîmes", "Niort",
  "Noisy-le-Grand", "Oloron-Sainte-Marie", "Orange", "Orléans", "Orvault", "Palaiseau",
  "Pantin", "Paris", "Pau", "Périgueux", "Perpignan", "Pessac", "Pointe-à-Pitre", "Poissy",
  "Poitiers", "Pontault-Combault", "Pontivy", "Porto-Vecchio", "Puteaux", "Quimper", "Reims",
  "Rennes", "Rezé", "Roanne", "Rochefort", "Rodez", "Romans-sur-Isère", "Roubaix", "Rouen",
  "Royan", "Saint-André", "Saint-Brieuc", "Saint-Denis", "Saint-Dié-des-Vosges",
  "Saint-Dizier", "Saint-Étienne", "Saint-Germain-en-Laye", "Saint-Lô", "Saint-Louis",
  "Saint-Malo", "Saint-Martin-d'Hères", "Saint-Nazaire", "Saint-Paul", "Saint-Pierre",
  "Saint-Quentin", "Saint-Raphaël", "Saintes", "Sarcelles", "Sarreguemines", "Saumur",
  "Savigny-sur-Orge", "Schiltigheim", "Sens", "Sète", "Soissons", "Sotteville-lès-Rouen",
  "Strasbourg", "Talence", "Tarbes", "Thionville", "Thonon-les-Bains", "Thouars", "Toulon",
  "Toulouse", "Tourcoing", "Tours", "Troyes", "Tulle", "Valence", "Valenciennes",
  "Vandoeuvre-lès-Nancy", "Vannes", "Vénissieux", "Verdun", "Vernon", "Versailles", "Vertou",
  "Vesoul", "Vichy", "Vienne", "Vierzon", "Villeneuve-d'Ascq", "Villeneuve-sur-Lot",
  "Villeurbanne", "Vitry-sur-Seine",
];

const CAMEROUN_CITIES = [
  "Bafang", "Bafoussam", "Bamenda", "Bertoua", "Buea", "Dschang", "Douala", "Ebolowa", "Edéa",
  "Foumban", "Garoua", "Guider", "Kousséri", "Kribi", "Kumba", "Limbe", "Maroua", "Mbalmayo",
  "Mora", "Ngaoundéré", "Nkongsamba", "Sangmélima", "Tibati", "Yaoundé", "Yokadouma",
];

const AFRIQUE_CITIES = [
  "Abidjan", "Abuja", "Accra", "Addis-Abeba", "Alger", "Antananarivo", "Bamako", "Bangui",
  "Banjul", "Bissau", "Blantyre", "Brazzaville", "Bujumbura", "Cairo", "Casablanca",
  "Cotonou", "Dakar", "Dar es Salaam", "Djibouti", "Douala", "Freetown", "Gaborone", "Garoua",
  "Gitega", "Harare", "Johannesburg", "Juba", "Kampala", "Khartoum", "Kigali", "Kinshasa",
  "Libreville", "Lilongwe", "Lomé", "Luanda", "Lusaka", "Malabo", "Maputo", "Maroua",
  "Maseru", "Mbabane", "Mogadiscio", "Monrovia", "Moroni", "N'Djamena", "Nairobi", "Niamey",
  "Nouakchott", "Ouagadougou", "Pointe-Noire", "Port-Louis", "Porto-Novo", "Praia",
  "Pretoria", "Rabat", "Saint-Denis", "São Tomé", "Tanger", "Tripoli", "Tunis", "Victoria",
  "Windhoek", "Yaoundé", "Yamoussoukro", "Yaoundé", "Le Cap", "Alexandrie", "Kano", "Lagos",
  "Ibadan", "Kumasi", "Tamale", "Bobo-Dioulasso", "Kankan", "Thiès", "Touba", "Bouaké",
];

const SOCIAL_CITIES = [
  "Cameroun", "Douala", "Yaoundé", "Bafoussam", "Bamenda", "Garoua", "Maroua", "Abidjan",
  "Dakar", "Lagos", "Accra", "Libreville", "Brazzaville", "Kinshasa", "N'Djamena", "Bangui",
  "Cotonou", "Lomé", "Bamako", "Ouagadougou", "Niamey", "France", "Paris", "Lyon", "Marseille",
  "Toulouse", "Bordeaux", "Lille", "Nantes", "Strasbourg", "Montpellier", "Rennes", "Nice",
];

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
}

/** Villes / zones proposées pour chaque source géographique. */
export const TENDER_CITY_OPTIONS: Record<TenderPays, string[]> = {
  France: uniqueSorted(FRANCE_CITIES),
  Cameroun: uniqueSorted(CAMEROUN_CITIES),
  Afrique: uniqueSorted(AFRIQUE_CITIES),
  "Réseaux sociaux": uniqueSorted(SOCIAL_CITIES),
};

/** Normalise une chaîne pour la recherche (minuscules, sans accent). */
export function normalizeTenderSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
