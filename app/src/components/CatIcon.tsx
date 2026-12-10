import {
  Ambulance, ArrowLeftRight, Award, Baby, BadgePercent, Banknote, Bed, Beef, Bone, BookOpen, Bot, Brain, Briefcase,
  Building, Building2, Bus, CalendarClock, Cake, Candy, Car, Carrot, ChartLine, CircleEllipsis, ClipboardCheck,
  Cloud, Code, Coffee, Coins, CreditCard, Croissant, CupSoda, Dices, Droplet, Dumbbell, FileText, Film, Flame,
  Flower2, Footprints, Fuel, Gamepad2, Gavel, Gem, Gift, Glasses, GraduationCap, Hammer, Hand, HandCoins, HandHeart,
  Headphones, HeartHandshake, HeartPulse, House, IceCreamCone, KeyRound, Landmark, Languages, Laptop, Luggage, Map,
  Milk, Monitor, Mountain, Music, Package, Palette, PartyPopper, PawPrint, Pen, Percent, Phone, PiggyBank, Pill,
  Pizza, Plane, Plug, Popcorn, Presentation, Receipt, RotateCcw, Router, Sandwich, Scale, School, Scissors, Shapes,
  Shield, ShieldCheck, Shirt, ShoppingBag, ShoppingBasket, Smartphone, Sofa, Sparkles, SquareParking, Stamp,
  Stethoscope, Store, Tag, TestTube, Ticket, ToyBrick, Train, TrainFront, TrendingUp, Trophy, Truck, Users, Utensils,
  UtensilsCrossed, Watch, Wrench, Zap, type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  Ambulance, ArrowLeftRight, Award, Baby, BadgePercent, Banknote, Bed, Beef, Bone, BookOpen, Bot, Brain, Briefcase,
  Building, Building2, Bus, CalendarClock, Cake, Candy, Car, Carrot, ChartLine, CircleEllipsis, ClipboardCheck,
  Cloud, Code, Coffee, Coins, CreditCard, Croissant, CupSoda, Dices, Droplet, Dumbbell, FileText, Film, Flame,
  Flower2, Footprints, Fuel, Gamepad2, Gavel, Gem, Gift, Glasses, GraduationCap, Hammer, Hand, HandCoins, HandHeart,
  Headphones, HeartHandshake, HeartPulse, House, IceCreamCone, KeyRound, Landmark, Languages, Laptop, Luggage, Map,
  Milk, Monitor, Mountain, Music, Package, Palette, PartyPopper, PawPrint, Pen, Percent, Phone, PiggyBank, Pill,
  Pizza, Plane, Plug, Popcorn, Presentation, Receipt, RotateCcw, Router, Sandwich, Scale, School, Scissors, Shapes,
  Shield, ShieldCheck, Shirt, ShoppingBag, ShoppingBasket, Smartphone, Sofa, Sparkles, SquareParking, Stamp,
  Stethoscope, Store, Tag, TestTube, Ticket, ToyBrick, Train, TrainFront, TrendingUp, Trophy, Truck, Users, Utensils,
  UtensilsCrossed, Watch, Wrench, Zap,
};

/** Icons offered when the user creates a new main category. */
export const PICKABLE_ICONS = [
  'Tag', 'Shapes', 'ShoppingBag', 'Utensils', 'Coffee', 'Car', 'House', 'Receipt', 'Smartphone', 'HeartPulse',
  'Dumbbell', 'GraduationCap', 'Ticket', 'Plane', 'Gift', 'PawPrint', 'Baby', 'Briefcase', 'Laptop', 'Coins',
  'PiggyBank', 'Gem', 'Music', 'Palette',
];

export function CatIcon({ name, size = 20 }: { name?: string; size?: number }) {
  const Icon = (name && ICONS[name]) || Tag;
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}
