/**
 * Word lists for the writing check. Built in, so the check works offline.
 *
 * MEDICAL holds terms of physiology, biochemistry and medicine; a word one
 * letter away from one of them (and known to neither list) is offered
 * that term. COMMON holds everyday words that charts use, so they are never
 * taken for misspelt medical terms. MISSPELLINGS maps frequent slips to the
 * right word. MIXED_CASE lists terms whose odd capitals are correct.
 */

const words = (s: string) => s.trim().split(/\s+/);

export const MEDICAL = new Set(
  words(`
  absorption reabsorption secretion excretion filtration diffusion osmosis transport uptake clearance
  acetylcholine acetylcholinesterase adrenaline noradrenaline epinephrine norepinephrine dopamine serotonin histamine
  glutamate glycine aspartate gamma aminobutyric melatonin endorphin enkephalin substance oxytocin vasopressin
  insulin glucagon somatostatin amylin incretin ghrelin leptin adiponectin resistin cholecystokinin gastrin secretin
  motilin calcitonin parathyroid thyroxine triiodothyronine thyroglobulin thyrotropin corticotropin adrenocorticotropic
  cortisol cortisone corticosterone aldosterone androgen androgens estrogen estrogens oestrogen oestradiol estradiol
  progesterone testosterone dihydrotestosterone prolactin somatotropin gonadotropin gonadotropins luteinizing
  follicle stimulating inhibin activin erythropoietin thrombopoietin renin angiotensin angiotensinogen bradykinin
  kallikrein natriuretic atrial endothelin prostaglandin prostaglandins prostacyclin thromboxane leukotriene
  leukotrienes cytokine cytokines interleukin interferon chemokine chemokines hormone hormones neurotransmitter
  neurotransmitters neuropeptide neuromodulator
  hypothalamus hypothalamic pituitary hypophysis adenohypophysis neurohypophysis thyroid adrenal adrenals medulla
  cortex cortical pancreas pancreatic islets langerhans liver hepatic hepatocyte hepatocytes kidney kidneys renal
  nephron nephrons glomerulus glomeruli glomerular tubule tubules tubular collecting duct ureter bladder urethra
  stomach duodenum jejunum ileum colon rectum intestine intestinal esophagus oesophagus gallbladder bile biliary
  spleen thymus lymph lymphatic marrow bone skeletal muscle muscles myocyte myocytes cardiomyocyte cardiomyocytes
  heart cardiac myocardium myocardial endocardium pericardium atrium atria ventricle ventricles ventricular aorta
  aortic artery arteries arterial arteriole arterioles capillary capillaries venule venules vein veins venous
  vascular endothelium endothelial smooth lung lungs pulmonary alveolus alveoli alveolar bronchus bronchi
  bronchiole bronchioles trachea larynx pharynx diaphragm pleura pleural brain cerebrum cerebral cerebellum
  brainstem hippocampus amygdala thalamus striatum spinal neuron neurons neurone neurones axon axons dendrite
  dendrites synapse synapses synaptic ganglion ganglia nerve nerves vagus vagal sympathetic parasympathetic
  autonomic somatic sensory motor afferent efferent receptor receptors baroreceptor baroreceptors chemoreceptor
  chemoreceptors mechanoreceptor nociceptor photoreceptor adrenergic cholinergic muscarinic nicotinic dopaminergic
  serotonergic glutamatergic agonist antagonist inhibitor inhibitors
  adipose adipocyte adipocytes fibroblast fibroblasts macrophage macrophages monocyte monocytes neutrophil
  neutrophils eosinophil eosinophils basophil basophils lymphocyte lymphocytes leukocyte leukocytes leucocyte
  erythrocyte erythrocytes platelet platelets megakaryocyte thrombocyte reticulocyte plasma serum antibody
  antibodies antigen antigens immunoglobulin complement phagocytosis opsonization inflammation inflammatory
  immune immunity immunological autoimmune allergen allergic anaphylaxis hypersensitivity
  glucose glycogen glycolysis gluconeogenesis glycogenolysis glycogenesis lipolysis lipogenesis ketogenesis
  ketone ketones ketosis ketoacidosis proteolysis fatty triglyceride triglycerides cholesterol lipoprotein
  lipoproteins phospholipid phospholipids protein proteins amino peptide peptides enzyme enzymes kinase kinases
  phosphatase phosphorylase hexokinase glucokinase phosphorylation dephosphorylation metabolism metabolic
  catabolism anabolism mitochondria mitochondrion mitochondrial ribosome ribosomes nucleus nuclear cytoplasm
  cytoplasmic cytosol membrane membranes transcription translation apoptosis necrosis autophagy proliferation
  differentiation hypertrophy hyperplasia atrophy fibrosis
  sodium potassium calcium magnesium chloride bicarbonate phosphate sulfate ammonia ammonium hydrogen oxygen
  carbon dioxide nitrogen nitric oxide electrolyte electrolytes osmolality osmolarity tonicity
  depolarization depolarisation repolarization repolarisation hyperpolarization hyperpolarisation threshold
  potential conduction contraction relaxation excitation coupling
  homeostasis feedback negative positive stimulation inhibition activation suppression regulation
  vasodilation vasoconstriction vasodilator vasoconstrictor perfusion ventilation respiration oxygenation
  hypertension hypotension tachycardia bradycardia arrhythmia fibrillation ischemia ischaemia infarction
  thrombosis thrombus embolism embolus atherosclerosis stenosis aneurysm hemorrhage haemorrhage coagulation
  fibrinogen fibrin thrombin prothrombin plasminogen plasmin anticoagulant hemostasis haemostasis
  hemoglobin haemoglobin myoglobin anemia anaemia polycythemia hypoxia hypoxemia hypercapnia hypocapnia
  acidosis alkalosis hyperglycemia hypoglycemia hyperglycaemia hypoglycaemia hyperkalemia hypokalemia
  hypernatremia hyponatremia hypercalcemia hypocalcemia diabetes diabetic insulinoma pheochromocytoma
  hyperthyroidism hypothyroidism goitre goiter cushing addison acromegaly edema oedema ascites jaundice cirrhosis
  hepatitis nephritis nephropathy neuropathy retinopathy cardiomyopathy pneumonia asthma emphysema bronchitis
  dyspnea dyspnoea tachypnea apnea apnoea syncope shock sepsis septic fever pyrexia infection bacteria
  bacterial virus viral fungal parasite pathogen pathogens toxin toxins
  diuresis diuretic diuretics natriuresis polyuria oliguria anuria proteinuria glycosuria hematuria
  pharmacokinetics pharmacodynamics bioavailability metabolite metabolites dose dosage medication medications
  analgesic analgesia anesthesia anaesthesia sedation steroid steroids corticosteroid corticosteroids
  glucocorticoid glucocorticoids mineralocorticoid mineralocorticoids catecholamine catecholamines
  vitamin vitamins mediator mediators mediated
  translocation vasodilatation corticotrophin thyrotrophin gonadotrophin gonadotrophins somatotrophin
  adrenocorticotrophic hypoxaemia hyperkalaemia hypokalaemia hypernatraemia hyponatraemia hypercalcaemia
  hypocalcaemia polycythaemia opsonisation neuroendocrine endocrine exocrine paracrine autocrine
  `),
);

export const COMMON = new Set(
  words(`
  a an the and or but nor not no yes if then than so as at by for from in into of on onto off out over under up
  down to with within without via per through throughout between among across after before during while until
  since because although though whereas when where which who whom whose what why how that this these those
  it its they them their there here is are was were be been being am do does did done has have had having can
  could may might must shall should will would also only just very more most less least much many few some any
  all both each every either neither other another such same own new old high low higher lower large small
  long short early late fast slow first second third last next main major minor key total net free bound
  increase increases increased increasing decrease decreases decreased decreasing rise rises rising raised
  fall falls falling fell drop drops dropped reduce reduces reduced reducing reduction elevate elevated
  elevation enhance enhanced enhances promote promotes promoted stimulate stimulates stimulated stimulating
  inhibit inhibits inhibited inhibiting block blocks blocked blocking activate activates activated activating
  suppress suppresses suppressed trigger triggers triggered cause causes caused causing lead leads leading led
  result results resulting resulted produce produces produced producing production release releases released
  releasing secrete secretes secreted secreting excrete excretes excreted absorb absorbs absorbed bind binds
  binding bound enter enters entered exit exits leave leaves move moves moved movement flow flows flowing
  change changes changed changing effect effects affect affects affected response responses respond responds
  control controls controlled regulate regulates regulated regulating regulatory signal signals signalling
  signaling pathway pathways process processes mechanism mechanisms function functions functional level
  levels amount amounts rate rates concentration concentrations pressure pressures volume volumes output
  input supply demand need needs loss gain balance state system systems body blood cell cells tissue tissues
  organ organs surface wall walls space spaces fluid fluids water salt acid base energy heat temperature
  time phase stage cycle chain step steps action actions activity reaction reactions role site sites target
  targets source sources type types form forms group groups factor factors agent agents drug drugs treatment
  therapy disease disorder disorders condition conditions symptom symptoms sign signs patient patients risk
  damage injury failure normal abnormal chronic acute severe mild primary secondary local systemic central
  peripheral internal external upper lower left right anterior posterior inner outer active passive direct
  indirect overall general specific various several further additional reduced increased stress exercise
  sleep food meal meals diet fasting feeding hunger thirst pain eating drinking intake storage stores stored
  breakdown synthesis formation build builds building uptake transport carried carries carry carrier
  channel channels pump pumps gate gates open opens opened close closes closed
  insulin glucose
  `),
);

/** Terms whose capitals look odd but are right; never changed. */
export const MIXED_CASE = new Set(
  words(`
  cAMP cGMP mRNA tRNA rRNA siRNA miRNA mtDNA cDNA dsDNA ssRNA pH pKa pCO2 pO2 mmHg mEq mOsm mOsmol iNOS eNOS nNOS
  mTOR mTORC1 mTORC2 NaCl KCl HCl CaCl2 MgSO4 NaHCO3 HbA1c IgG IgA IgM IgE IgD ACh AChE GnRH NADH NADPH FADH2
  ATPase GTPase DNase RNase mL dL µL kPa mV mA kJ kcal mmol µmol nmol pmol mg kg µg ng IU mIU eGFR sCr
  PaO2 PaCO2 SpO2 SaO2 FiO2 PaO₂ PaCO₂ SpO₂ SaO₂ FiO₂ pCO₂ pO₂ IgG4 TNFα IFNγ NFκB NF-κB TGFβ
  `),
);

/** Frequent slips (lower case) and the word meant. */
export const MISSPELLINGS: Record<string, string> = {
  teh: 'the', hte: 'the', adn: 'and', nad: 'and', taht: 'that', thier: 'their', wich: 'which', whcih: 'which',
  becuase: 'because', becasue: 'because', beacuse: 'because', recieve: 'receive', recieves: 'receives',
  recieved: 'received', seperate: 'separate', seperated: 'separated', occured: 'occurred', occuring: 'occurring',
  occurence: 'occurrence', untill: 'until', definately: 'definitely', accomodate: 'accommodate',
  existance: 'existence', independant: 'independent', dependant: 'dependent', beleive: 'believe',
  acheive: 'achieve', acheived: 'achieved', alot: 'a lot', wether: 'whether', thru: 'through',
  increse: 'increase', incresed: 'increased', increace: 'increase', increaed: 'increased', decrese: 'decrease',
  decresed: 'decreased', decreace: 'decrease', releace: 'release', releaed: 'released', relese: 'release', resposne: 'response', reponse: 'response', responce: 'response', proccess: 'process',
  procces: 'process', pathwya: 'pathway', mechansim: 'mechanism', mechanisim: 'mechanism',
  concentation: 'concentration', concentraion: 'concentration', pressue: 'pressure', presure: 'pressure',
  insuline: 'insulin', insullin: 'insulin', glucagen: 'glucagon', glucogon: 'glucagon', glycogon: 'glycogen',
  glucoze: 'glucose', glocose: 'glucose', gluocse: 'glucose', hypothalmus: 'hypothalamus',
  hypothalamous: 'hypothalamus', pituatary: 'pituitary', pitutary: 'pituitary', pituitry: 'pituitary',
  pitiutary: 'pituitary', cortizol: 'cortisol', cortisole: 'cortisol', aldosteron: 'aldosterone',
  aldesterone: 'aldosterone', angiotensine: 'angiotensin', angiotension: 'angiotensin', renine: 'renin',
  seratonin: 'serotonin', serotinin: 'serotonin', dopamin: 'dopamine', acetylcholin: 'acetylcholine',
  acetylcholene: 'acetylcholine', norepinepherine: 'norepinephrine', norepinephrin: 'norepinephrine',
  epinepherine: 'epinephrine', epinephrin: 'epinephrine', thyriod: 'thyroid',
  parathyriod: 'parathyroid', pancrease: 'pancreas', pancres: 'pancreas', kidny: 'kidney', kindey: 'kidney',
  vasopresin: 'vasopressin', vasopressen: 'vasopressin', oxytocine: 'oxytocin', estrogin: 'estrogen',
  testosteron: 'testosterone', testostrone: 'testosterone', progesteron: 'progesterone', prolactine: 'prolactin',
  gluconeogensis: 'gluconeogenesis', gluconeogenisis: 'gluconeogenesis', glycolisis: 'glycolysis',
  glycolsis: 'glycolysis', glycogenolisis: 'glycogenolysis', lipolisis: 'lipolysis', homeostatis: 'homeostasis',
  homeostatsis: 'homeostasis', homeostais: 'homeostasis', metabolisim: 'metabolism', metabolsim: 'metabolism',
  harmone: 'hormone', harmones: 'hormones', hormon: 'hormone', recepter: 'receptor', recepters: 'receptors',
  receptror: 'receptor', reciever: 'receiver', enzym: 'enzyme', synaps: 'synapse', sympatetic: 'sympathetic',
  symphathetic: 'sympathetic', parasympatetic: 'parasympathetic', parasymphathetic: 'parasympathetic',
  inhibtion: 'inhibition', inhibiton: 'inhibition', inhibtor: 'inhibitor', stimulaton: 'stimulation',
  stimultion: 'stimulation', secreation: 'secretion', secrtion: 'secretion', absorbtion: 'absorption',
  reabsorbtion: 'reabsorption', excreation: 'excretion', filtraton: 'filtration', glomerulas: 'glomerulus',
  glomerolus: 'glomerulus', nuetrophil: 'neutrophil', nuetrophils: 'neutrophils', lymphocite: 'lymphocyte',
  lymphocites: 'lymphocytes', macrophague: 'macrophage', platlet: 'platelet', platlets: 'platelets',
  erythrocite: 'erythrocyte', inflamation: 'inflammation', inflamatory: 'inflammatory', cytokin: 'cytokine',
  histamin: 'histamine', prostoglandin: 'prostaglandin', prostoglandins: 'prostaglandins',
  vasodialation: 'vasodilation', vasodilitation: 'vasodilation',
  hypertention: 'hypertension', hypotention: 'hypotension', tachicardia: 'tachycardia', bradicardia: 'bradycardia',
  arrythmia: 'arrhythmia', arrhytmia: 'arrhythmia', diabetis: 'diabetes', diabeties: 'diabetes',
  hyperglycemea: 'hyperglycemia', hyperglicemia: 'hyperglycemia', hypoglicemia: 'hypoglycemia',
  dispnea: 'dyspnea', pnemonia: 'pneumonia', neumonia: 'pneumonia', aveoli: 'alveoli', alveolie: 'alveoli',
  surfactent: 'surfactant', perfussion: 'perfusion', diruetic: 'diuretic', potasium: 'potassium',
  potassuim: 'potassium', calcuim: 'calcium', magnesuim: 'magnesium', magnisium: 'magnesium',
  phosphat: 'phosphate', phospate: 'phosphate', bicarbonite: 'bicarbonate', cholestrol: 'cholesterol',
  cholesteral: 'cholesterol', triglyseride: 'triglyceride', lipoprotien: 'lipoprotein', protien: 'protein',
  protiens: 'proteins', imune: 'immune', imunity: 'immunity', bactiria: 'bacteria', apoptosys: 'apoptosis',
  coagualtion: 'coagulation', hemorrage: 'hemorrhage', hemmorhage: 'hemorrhage', haemorrage: 'haemorrhage',
  cerebelum: 'cerebellum', neurotransmiter: 'neurotransmitter', neurotransmiters: 'neurotransmitters',
  adrenegic: 'adrenergic', muscarenic: 'muscarinic', threshhold: 'threshold', membrain: 'membrane',
  mitochondira: 'mitochondria', mitocondria: 'mitochondria', ribozome: 'ribosome', neucleus: 'nucleus',
  phosphorilation: 'phosphorylation', kinaze: 'kinase', phosphotase: 'phosphatase', adipous: 'adipose',
  skeletel: 'skeletal', muscel: 'muscle', muscels: 'muscles', artary: 'artery',
  arterys: 'arteries', capilary: 'capillary', capilaries: 'capillaries', ventrical: 'ventricle',
  ventricals: 'ventricles', atrum: 'atrium', oxegen: 'oxygen', oxigen: 'oxygen', hemoglobine: 'hemoglobin',
  feeback: 'feedback', feedbak: 'feedback', negitive: 'negative', postive: 'positive', possitive: 'positive',
};

/** Chemical formulas written with plain digits, and with subscripts. */
export const FORMULAS: Record<string, string> = {
  CO2: 'CO₂', O2: 'O₂', H2O: 'H₂O', H2O2: 'H₂O₂', HCO3: 'HCO₃', H2CO3: 'H₂CO₃', NH3: 'NH₃', NH4: 'NH₄',
  PO4: 'PO₄', HPO4: 'HPO₄', H2PO4: 'H₂PO₄', SO4: 'SO₄', CaCO3: 'CaCO₃', NaHCO3: 'NaHCO₃', PaO2: 'PaO₂',
  PaCO2: 'PaCO₂', PCO2: 'PCO₂', pCO2: 'pCO₂', PO2: 'PO₂', pO2: 'pO₂', SpO2: 'SpO₂', SaO2: 'SaO₂', FiO2: 'FiO₂',
  PAO2: 'PAO₂', PACO2: 'PACO₂',
};

/** Short words that end in a full stop without ending a sentence. */
export const ABBREVIATIONS = new Set(
  words(`e.g i.e etc vs approx cf al fig figs ca incl min max resp no nos dr st mr mrs ms prof dept sec hr hrs wk
  mo yr yrs vol esp viz inc ltd co`),
);

/** Lower-case words fine at the start of a box: units and the like. */
export const LOWER_START = new Set(
  words(`mg kg g ml l mmol µmol nmol µg ng iv im sc po x vs e.g i.e mcg pg dl µl pmol mol meq mosm iu mm cm nm µm bpm mmhg kpa ms min sec`),
);

/** Units: kept small after a number ("4 h", "10 u") and in a rate of units ("ml/kg/h"), in either style. */
export const UNITS = new Set(
  words(`mg kg g µg mcg ng pg ml l dl µl mmol µmol nmol pmol mol meq mosm iu u min h hr hrs s sec ms mm cm nm µm m2 m² bpm mmhg kpa`),
);

/** How often and when a dose is given: kept small after the first word, in either style. */
export const DOSE_WORDS = new Set(words(`od bd tds tid bid qds qid qd prn stat nocte mane`));

/** Words Title Case leaves small unless they come first: articles, short joining words and prepositions. */
export const SMALL_WORDS = new Set(words(`a an the and but or nor as at by for from in into of off on onto per to up via vs with`));

/** Two-letter element symbols that are not English words: sentence case leaves their capital. */
export const ELEMENTS = new Set(words(`Na Cl Ca Mg Fe Zn Cu Mn Co Li Se Cr Al Hg Pb Ag Au Pt Sr Ba Br Rb Cs`));

/** Names used in medicine and biology: sentence case leaves their capital. */
export const PROPER_NAMES = new Set(
  words(`Krebs Golgi Cushing Addison Langerhans Starling Frank Purkinje Parkinson Alzheimer Graves Hashimoto Conn Bowman Henle
  Kupffer Leydig Sertoli Schwann Ranvier Broca Wernicke Hodgkin Huntington Crohn Down Turner Klinefelter Cori Michaelis Menten
  Henderson Hasselbalch Nernst Goldman Fick Poiseuille Laplace Bohr Haldane Hering Breuer Bainbridge Cajal Nissl Meissner Pacini
  Ruffini Merkel Auerbach Brunner Paneth Peyer Hassall Cowper Bartholin Fallopian Eustachian Wharton Volkmann Haversian Sharpey
  Korotkoff Frank-Starling Hering-Breuer Wolff Parkinson's Alzheimer's Cushing's Addison's Graves' Crohn's Hodgkin's Down's`),
);
