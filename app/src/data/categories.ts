/**
 * Default category tree for TraWealth.
 * Built for everyday life in Iran. Users can rename, hide, or add categories at any level.
 * `id` values are stable keys: never change them once released, or users' data loses its link.
 */
export interface CatSeed {
  id: string;
  fa: string;
  en: string;
  icon?: string;
  children?: CatSeed[];
}

export const EXPENSE_TREE: CatSeed[] = [
  { id: 'groceries', fa: 'خوراک و خواربار', en: 'Groceries', icon: 'ShoppingBasket', children: [
    { id: 'groceries.supermarket', fa: 'سوپرمارکت و خواربار', en: 'Supermarket' },
    { id: 'groceries.produce', fa: 'میوه و سبزی', en: 'Fruit & vegetables', icon: 'Carrot' },
    { id: 'groceries.meat', fa: 'گوشت، مرغ و ماهی', en: 'Meat, chicken & fish', icon: 'Beef' },
    { id: 'groceries.dairy', fa: 'لبنیات و تخم‌مرغ', en: 'Dairy & eggs', icon: 'Milk' },
    { id: 'groceries.bread', fa: 'نان', en: 'Bread', icon: 'Croissant' },
    { id: 'groceries.rice', fa: 'برنج، حبوبات و روغن', en: 'Rice, legumes & oil' },
    { id: 'groceries.snacks', fa: 'تنقلات و شیرینی', en: 'Snacks & sweets', icon: 'Candy' },
    { id: 'groceries.drinks', fa: 'آب و نوشیدنی', en: 'Water & drinks', icon: 'CupSoda' },
    { id: 'groceries.cleaning', fa: 'شوینده و بهداشتی', en: 'Cleaning & toiletries' },
  ]},
  { id: 'dining', fa: 'رستوران و کافه', en: 'Eating out', icon: 'UtensilsCrossed', children: [
    { id: 'dining.restaurant', fa: 'رستوران', en: 'Restaurant', icon: 'Utensils' },
    { id: 'dining.fastfood', fa: 'فست‌فود', en: 'Fast food', icon: 'Pizza' },
    { id: 'dining.cafe', fa: 'کافه و قهوه', en: 'Café & coffee', icon: 'Coffee' },
    { id: 'dining.delivery', fa: 'سفارش آنلاین غذا', en: 'Food delivery' },
    { id: 'dining.work', fa: 'ناهار محل کار یا دانشگاه', en: 'Lunch at work or uni', icon: 'Sandwich' },
    { id: 'dining.dessert', fa: 'بستنی و شیرینی‌فروشی', en: 'Ice cream & pastry', icon: 'IceCreamCone' },
  ]},
  { id: 'transport', fa: 'رفت‌وآمد', en: 'Transport', icon: 'Bus', children: [
    { id: 'transport.ride', fa: 'تاکسی اینترنتی', en: 'Ride-hailing (Snapp, Tapsi)', icon: 'Car' },
    { id: 'transport.taxi', fa: 'تاکسی', en: 'Taxi' },
    { id: 'transport.metro', fa: 'مترو و اتوبوس', en: 'Metro & bus', icon: 'TrainFront' },
    { id: 'transport.fuel', fa: 'بنزین و سوخت', en: 'Fuel', icon: 'Fuel' },
    { id: 'transport.parking', fa: 'پارکینگ و طرح ترافیک', en: 'Parking & traffic zone', icon: 'SquareParking' },
    { id: 'transport.tolls', fa: 'عوارض آزادراه', en: 'Highway tolls' },
    { id: 'transport.fines', fa: 'جریمه رانندگی', en: 'Traffic fines' },
    { id: 'transport.intercity', fa: 'اتوبوس و قطار بین‌شهری', en: 'Intercity bus & train', icon: 'Train' },
  ]},
  { id: 'vehicle', fa: 'خودرو و موتور', en: 'Car & motorbike', icon: 'Car', children: [
    { id: 'vehicle.service', fa: 'سرویس و تعمیر', en: 'Service & repair', icon: 'Wrench' },
    { id: 'vehicle.oil', fa: 'تعویض روغن', en: 'Oil change' },
    { id: 'vehicle.tires', fa: 'لاستیک و قطعات', en: 'Tyres & parts' },
    { id: 'vehicle.inspection', fa: 'معاینه فنی', en: 'Technical inspection' },
    { id: 'vehicle.wash', fa: 'کارواش', en: 'Car wash' },
    { id: 'vehicle.accessories', fa: 'لوازم جانبی', en: 'Accessories' },
  ]},
  { id: 'housing', fa: 'خانه و مسکن', en: 'Housing', icon: 'House', children: [
    { id: 'housing.rent', fa: 'اجاره‌بها', en: 'Rent', icon: 'KeyRound' },
    { id: 'housing.charge', fa: 'شارژ ساختمان', en: 'Building charge', icon: 'Building2' },
    { id: 'housing.repair', fa: 'تعمیرات خانه', en: 'Home repairs', icon: 'Hammer' },
    { id: 'housing.furniture', fa: 'لوازم خانه و مبلمان', en: 'Furniture & homeware', icon: 'Sofa' },
    { id: 'housing.appliances', fa: 'لوازم برقی', en: 'Appliances', icon: 'Plug' },
    { id: 'housing.moving', fa: 'اسباب‌کشی', en: 'Moving', icon: 'Truck' },
    { id: 'housing.agency', fa: 'کمیسیون مشاور املاک', en: 'Real estate agent fee' },
  ]},
  { id: 'bills', fa: 'قبوض', en: 'Bills & utilities', icon: 'Receipt', children: [
    { id: 'bills.electricity', fa: 'برق', en: 'Electricity', icon: 'Zap' },
    { id: 'bills.water', fa: 'آب', en: 'Water', icon: 'Droplet' },
    { id: 'bills.gas', fa: 'گاز', en: 'Gas', icon: 'Flame' },
    { id: 'bills.landline', fa: 'تلفن ثابت', en: 'Landline', icon: 'Phone' },
    { id: 'bills.internet', fa: 'اینترنت خانگی', en: 'Home internet', icon: 'Router' },
    { id: 'bills.mobile', fa: 'شارژ و بسته اینترنت موبایل', en: 'Mobile credit & data', icon: 'Smartphone' },
    { id: 'bills.municipal', fa: 'عوارض شهرداری و پسماند', en: 'Municipal fees' },
  ]},
  { id: 'digital', fa: 'اشتراک و خدمات دیجیتال', en: 'Subscriptions & digital', icon: 'Monitor', children: [
    { id: 'digital.video', fa: 'فیلم و سریال آنلاین', en: 'Video streaming', icon: 'Film' },
    { id: 'digital.music', fa: 'موسیقی و پادکست', en: 'Music & podcasts', icon: 'Headphones' },
    { id: 'digital.vpn', fa: 'فیلترشکن و VPN', en: 'VPN', icon: 'ShieldCheck' },
    { id: 'digital.apps', fa: 'اپلیکیشن و نرم‌افزار', en: 'Apps & software' },
    { id: 'digital.games', fa: 'بازی و آیتم بازی', en: 'Games & in-game items', icon: 'Gamepad2' },
    { id: 'digital.cloud', fa: 'فضای ابری و هاست', en: 'Cloud storage & hosting', icon: 'Cloud' },
    { id: 'digital.ai', fa: 'هوش مصنوعی', en: 'AI tools', icon: 'Bot' },
  ]},
  { id: 'shopping', fa: 'خرید و پوشاک', en: 'Shopping & clothing', icon: 'ShoppingBag', children: [
    { id: 'shopping.clothes', fa: 'لباس', en: 'Clothes', icon: 'Shirt' },
    { id: 'shopping.shoes', fa: 'کفش', en: 'Shoes', icon: 'Footprints' },
    { id: 'shopping.accessories', fa: 'کیف، ساعت و اکسسوری', en: 'Bags, watches & accessories', icon: 'Watch' },
    { id: 'shopping.electronics', fa: 'موبایل، لپ‌تاپ و لوازم دیجیتال', en: 'Phones, laptops & gadgets', icon: 'Laptop' },
    { id: 'shopping.online', fa: 'خرید اینترنتی', en: 'Online shopping', icon: 'Package' },
    { id: 'shopping.gold', fa: 'طلا و جواهر', en: 'Gold & jewellery', icon: 'Gem' },
  ]},
  { id: 'health', fa: 'سلامت و درمان', en: 'Health', icon: 'HeartPulse', children: [
    { id: 'health.doctor', fa: 'ویزیت پزشک', en: 'Doctor visit', icon: 'Stethoscope' },
    { id: 'health.medicine', fa: 'دارو', en: 'Medicine', icon: 'Pill' },
    { id: 'health.dental', fa: 'دندان‌پزشکی', en: 'Dentist' },
    { id: 'health.tests', fa: 'آزمایش و تصویربرداری', en: 'Lab tests & imaging', icon: 'TestTube' },
    { id: 'health.glasses', fa: 'عینک و لنز', en: 'Glasses & lenses', icon: 'Glasses' },
    { id: 'health.hospital', fa: 'بیمارستان و جراحی', en: 'Hospital & surgery', icon: 'Ambulance' },
    { id: 'health.therapy', fa: 'مشاوره و روان‌درمانی', en: 'Counselling & therapy', icon: 'Brain' },
    { id: 'health.physio', fa: 'فیزیوتراپی', en: 'Physiotherapy' },
  ]},
  { id: 'care', fa: 'آرایشی و مراقبت شخصی', en: 'Personal care', icon: 'Sparkles', children: [
    { id: 'care.salon', fa: 'آرایشگاه', en: 'Hair & salon', icon: 'Scissors' },
    { id: 'care.cosmetics', fa: 'لوازم آرایشی و پوست', en: 'Cosmetics & skincare' },
    { id: 'care.perfume', fa: 'عطر و ادکلن', en: 'Perfume' },
    { id: 'care.hygiene', fa: 'لوازم بهداشتی شخصی', en: 'Personal hygiene' },
  ]},
  { id: 'sport', fa: 'ورزش', en: 'Sport & fitness', icon: 'Dumbbell', children: [
    { id: 'sport.gym', fa: 'باشگاه', en: 'Gym membership' },
    { id: 'sport.class', fa: 'کلاس ورزشی', en: 'Sport classes' },
    { id: 'sport.gear', fa: 'تجهیزات و لباس ورزشی', en: 'Sport gear' },
    { id: 'sport.supplements', fa: 'مکمل', en: 'Supplements' },
  ]},
  { id: 'education', fa: 'آموزش', en: 'Education', icon: 'GraduationCap', children: [
    { id: 'education.tuition', fa: 'شهریه دانشگاه یا مدرسه', en: 'Tuition', icon: 'School' },
    { id: 'education.courses', fa: 'کلاس و دوره', en: 'Courses & classes', icon: 'Presentation' },
    { id: 'education.language', fa: 'کلاس زبان', en: 'Language classes', icon: 'Languages' },
    { id: 'education.books', fa: 'کتاب و جزوه', en: 'Books & notes', icon: 'BookOpen' },
    { id: 'education.exams', fa: 'آزمون و ثبت‌نام', en: 'Exams & registration', icon: 'ClipboardCheck' },
    { id: 'education.stationery', fa: 'لوازم‌التحریر', en: 'Stationery', icon: 'Pen' },
  ]},
  { id: 'fun', fa: 'تفریح و سرگرمی', en: 'Entertainment', icon: 'Ticket', children: [
    { id: 'fun.cinema', fa: 'سینما و تئاتر', en: 'Cinema & theatre', icon: 'Popcorn' },
    { id: 'fun.concert', fa: 'کنسرت', en: 'Concerts', icon: 'Music' },
    { id: 'fun.hangout', fa: 'دورهمی', en: 'Social gatherings', icon: 'Users' },
    { id: 'fun.gamenet', fa: 'گیم‌نت و بازی', en: 'Games & arcade', icon: 'Dices' },
    { id: 'fun.hobby', fa: 'سرگرمی و علاقه‌مندی', en: 'Hobbies', icon: 'Palette' },
    { id: 'fun.nature', fa: 'طبیعت‌گردی و کوه', en: 'Nature & hiking', icon: 'Mountain' },
  ]},
  { id: 'travel', fa: 'سفر', en: 'Travel', icon: 'Plane', children: [
    { id: 'travel.tickets', fa: 'بلیت هواپیما، قطار و اتوبوس', en: 'Flights, train & bus tickets' },
    { id: 'travel.stay', fa: 'هتل و اقامت', en: 'Hotel & stay', icon: 'Bed' },
    { id: 'travel.tour', fa: 'تور', en: 'Tours', icon: 'Map' },
    { id: 'travel.spending', fa: 'خرج‌های سفر', en: 'Spending on the trip', icon: 'Luggage' },
    { id: 'travel.documents', fa: 'پاسپورت، ویزا و عوارض خروج', en: 'Passport, visa & exit fee', icon: 'Stamp' },
  ]},
  { id: 'gifts', fa: 'هدیه و مناسبت‌ها', en: 'Gifts & occasions', icon: 'Gift', children: [
    { id: 'gifts.birthday', fa: 'هدیه تولد', en: 'Birthday gifts', icon: 'Cake' },
    { id: 'gifts.eidi', fa: 'عیدی', en: 'Eidi' },
    { id: 'gifts.wedding', fa: 'عروسی و مراسم', en: 'Weddings & ceremonies', icon: 'PartyPopper' },
    { id: 'gifts.flowers', fa: 'گل', en: 'Flowers', icon: 'Flower2' },
    { id: 'gifts.mourning', fa: 'ختم', en: 'Funeral' },
  ]},
  { id: 'charity', fa: 'خیریه و نذورات', en: 'Charity & giving', icon: 'HandHeart', children: [
    { id: 'charity.donation', fa: 'کمک به خیریه', en: 'Charity donations', icon: 'HeartHandshake' },
    { id: 'charity.sadaqah', fa: 'صدقه', en: 'Sadaqah' },
    { id: 'charity.nazr', fa: 'نذری', en: 'Nazri' },
    { id: 'charity.khums', fa: 'خمس و زکات', en: 'Khums & zakat', icon: 'Scale' },
    { id: 'charity.helping', fa: 'کمک به دیگران', en: 'Helping others', icon: 'Hand' },
  ]},
  { id: 'family', fa: 'خانواده و فرزندان', en: 'Family & kids', icon: 'Users', children: [
    { id: 'family.kids', fa: 'خرج بچه‌ها', en: 'Kids', icon: 'Baby' },
    { id: 'family.daycare', fa: 'مهدکودک و پرستار', en: 'Daycare & babysitter' },
    { id: 'family.toys', fa: 'اسباب‌بازی', en: 'Toys', icon: 'ToyBrick' },
    { id: 'family.parents', fa: 'کمک به پدر و مادر', en: 'Support for parents' },
    { id: 'family.allowance', fa: 'پول‌توجیبی', en: 'Pocket money' },
  ]},
  { id: 'pets', fa: 'حیوان خانگی', en: 'Pets', icon: 'PawPrint', children: [
    { id: 'pets.food', fa: 'غذا', en: 'Food', icon: 'Bone' },
    { id: 'pets.vet', fa: 'دامپزشک', en: 'Vet' },
    { id: 'pets.supplies', fa: 'لوازم', en: 'Supplies' },
  ]},
  { id: 'loans', fa: 'قسط و بدهی', en: 'Loans & installments', icon: 'CalendarClock', children: [
    { id: 'loans.bank', fa: 'قسط وام بانکی', en: 'Bank loan installment', icon: 'Landmark' },
    { id: 'loans.bnpl', fa: 'خرید اقساطی', en: 'Buy now, pay later' },
    { id: 'loans.card', fa: 'کارت اعتباری', en: 'Credit card payment', icon: 'CreditCard' },
    { id: 'loans.personal', fa: 'پس‌دادن قرض', en: 'Repaying a personal loan', icon: 'HandCoins' },
    { id: 'loans.interest', fa: 'سود و کارمزد وام', en: 'Loan interest & fees', icon: 'Percent' },
  ]},
  { id: 'bankfees', fa: 'کارمزد بانکی', en: 'Bank fees', icon: 'BadgePercent', children: [
    { id: 'bankfees.transfer', fa: 'کارمزد انتقال وجه', en: 'Transfer fees', icon: 'ArrowLeftRight' },
    { id: 'bankfees.sms', fa: 'هزینه پیامک بانکی', en: 'Bank SMS fee' },
    { id: 'bankfees.card', fa: 'صدور و تمدید کارت', en: 'Card issue & renewal', icon: 'CreditCard' },
    { id: 'bankfees.exchange', fa: 'کارمزد صرافی و خرید ارز', en: 'Exchange & crypto fees' },
  ]},
  { id: 'insurance', fa: 'بیمه', en: 'Insurance', icon: 'Shield', children: [
    { id: 'insurance.health', fa: 'بیمه تکمیلی درمان', en: 'Supplementary health' },
    { id: 'insurance.car', fa: 'بیمه شخص ثالث و بدنه', en: 'Car insurance', icon: 'Car' },
    { id: 'insurance.life', fa: 'بیمه عمر', en: 'Life insurance' },
    { id: 'insurance.home', fa: 'بیمه خانه و آتش‌سوزی', en: 'Home insurance', icon: 'House' },
    { id: 'insurance.social', fa: 'بیمه تأمین اجتماعی', en: 'Social security' },
  ]},
  { id: 'government', fa: 'مالیات و امور اداری', en: 'Taxes & paperwork', icon: 'Landmark', children: [
    { id: 'government.tax', fa: 'مالیات', en: 'Taxes', icon: 'FileText' },
    { id: 'government.services', fa: 'خدمات دولتی و پیشخوان', en: 'Government services' },
    { id: 'government.notary', fa: 'دفتر اسناد رسمی', en: 'Notary', icon: 'Stamp' },
    { id: 'government.legal', fa: 'وکیل و امور حقوقی', en: 'Lawyer & legal', icon: 'Gavel' },
    { id: 'government.postal', fa: 'پست و پیک', en: 'Post & courier', icon: 'Package' },
  ]},
  { id: 'work', fa: 'هزینه‌های کاری', en: 'Work expenses', icon: 'Briefcase', children: [
    { id: 'work.tools', fa: 'ابزار و تجهیزات', en: 'Tools & equipment', icon: 'Wrench' },
    { id: 'work.ads', fa: 'تبلیغات', en: 'Advertising' },
    { id: 'work.coworking', fa: 'فضای کار اشتراکی', en: 'Co-working space', icon: 'Building' },
  ]},
  // 0.10.3 (Ali): Investment is its own section, not an expense (the Dexie v14 upgrade removes the old branch).
  // A loss on selling an asset is a real expense, recorded by the app. No longer shown as a category (RETIRED below).
  { id: 'investing.loss', fa: 'زیان فروش دارایی', en: 'Loss on selling assets', icon: 'TrendingDown' },
  { id: 'expense.other', fa: 'سایر هزینه‌ها', en: 'Other expenses', icon: 'CircleEllipsis' },
];

export const INCOME_TREE: CatSeed[] = [
  { id: 'salary', fa: 'حقوق و دستمزد', en: 'Salary & wages', icon: 'Banknote', children: [
    { id: 'salary.monthly', fa: 'حقوق ماهانه', en: 'Monthly salary' },
    { id: 'salary.overtime', fa: 'اضافه‌کار', en: 'Overtime' },
    { id: 'salary.bonus', fa: 'پاداش و عیدی', en: 'Bonus & year-end bonus', icon: 'Award' },
    { id: 'salary.mission', fa: 'حق مأموریت', en: 'Field or travel allowance' },
  ]},
  { id: 'business', fa: 'کسب‌وکار و فریلنس', en: 'Business & freelance', icon: 'Laptop', children: [
    { id: 'business.freelance', fa: 'پروژه فریلنس', en: 'Freelance projects', icon: 'Code' },
    { id: 'business.sales', fa: 'فروش کالا یا خدمات', en: 'Sales', icon: 'Store' },
    { id: 'business.tutoring', fa: 'تدریس خصوصی', en: 'Private tutoring', icon: 'Presentation' },
    { id: 'business.parttime', fa: 'کار پاره‌وقت', en: 'Part-time work' },
  ]},
  { id: 'investment', fa: 'سرمایه‌گذاری', en: 'Investments', icon: 'TrendingUp', children: [
    { id: 'investment.deposit', fa: 'سود سپرده بانکی', en: 'Bank deposit interest', icon: 'PiggyBank' },
    { id: 'investment.stocks', fa: 'سود سهام و صندوق', en: 'Stocks & funds', icon: 'ChartLine' },
    { id: 'investment.rent', fa: 'اجاره ملک', en: 'Rental income', icon: 'KeyRound' },
    { id: 'investment.sale', fa: 'سود فروش طلا، ارز یا رمزارز', en: 'Profit from gold, FX or crypto', icon: 'Coins' },
  ]},
  { id: 'subsidy', fa: 'یارانه و کمک دولتی', en: 'Government support', icon: 'Landmark', children: [
    { id: 'subsidy.cash', fa: 'یارانه نقدی', en: 'Cash subsidy' },
    { id: 'subsidy.coupon', fa: 'کالابرگ', en: 'E-coupon (kalabarg)' },
  ]},
  { id: 'gift_in', fa: 'هدیه و کمک', en: 'Gifts & help', icon: 'Gift', children: [
    { id: 'gift_in.gift', fa: 'هدیه', en: 'Gifts received' },
    { id: 'gift_in.eidi', fa: 'عیدی', en: 'Eidi' },
    { id: 'gift_in.family', fa: 'کمک خانواده', en: 'Help from family', icon: 'Users' },
    { id: 'gift_in.allowance', fa: 'پول‌توجیبی', en: 'Pocket money' },
  ]},
  { id: 'refund', fa: 'بازگشت پول', en: 'Refunds & cashback', icon: 'RotateCcw', children: [
    { id: 'refund.refund', fa: 'لغو خرید', en: 'Purchase cancellation' },
    { id: 'refund.cashback', fa: 'کش‌بک و تخفیف', en: 'Cashback' },
  ]},
  { id: 'prize', fa: 'جایزه', en: 'Prizes', icon: 'Trophy' },
  { id: 'loan_in', fa: 'دریافت وام', en: 'Loan received', icon: 'Landmark' },
  { id: 'income.other', fa: 'سایر درآمدها', en: 'Other income', icon: 'CircleEllipsis' },
];

/** Category used automatically for the fee of a transfer. */
export const TRANSFER_FEE_CATEGORY = 'bankfees.transfer';

/**
 * Categories the app no longer has (0.37.0, Shahab) → the one that stands for them. They stay in the lists above and in the user's data, because
 * past entries hang on them and the place in the list is the colour; `foldCats()` / `foldEntries()` (lib/retired.ts) keep them out of sight.
 */
export const RETIRED: Record<string, string> = { 'investing.loss': 'expense.other', 'loans.personal': 'loans' };

/** A category the app itself records under. Deleting it takes it out of the lists; its record stays, so that no amount is lost (0.37.0). */
const APP = new Set(['investing', 'investment.sale', 'loan_in', 'loans.bank', 'loans.bnpl', 'expense.other', TRANSFER_FEE_CATEGORY]);
export const isAppCategory = (id: string) => APP.has(id) || id.startsWith('investing.') || id.startsWith('unsorted.');

const SEEDS = new Map<string, CatSeed>();
const collect = (list: CatSeed[]) => list.forEach((c) => { SEEDS.set(c.id, c); collect(c.children ?? []); });
collect([...EXPENSE_TREE, ...INCOME_TREE]);

/**
 * The app's own name of a ready-made category: from the lists above, not from the copy saved with the user's data, so a new name
 * shows for everybody at once (0.28.0). A name the user typed is `Category.name` and always wins.
 */
export const seedName = (id: string, lang: 'fa' | 'en'): string | undefined => SEEDS.get(id)?.[lang];
