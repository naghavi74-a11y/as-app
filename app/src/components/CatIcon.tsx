import type { CSSProperties } from 'react';
import {
  Ambulance, ArrowLeftRight, Award, Baby, BadgePercent, Banknote, Bed, Beef, Bone, BookOpen, Bot, Brain, Briefcase,
  Building, Building2, Bus, CalendarClock, Cake, Candy, Car, Carrot, ChartLine, CircleEllipsis, ClipboardCheck,
  Cloud, Code, Coffee, Coins, CreditCard, Croissant, CupSoda, Dices, Droplet, Dumbbell, FileText, Film, Flame,
  Flower2, Footprints, Fuel, Gamepad2, Gavel, Gem, Gift, Glasses, GraduationCap, Hammer, Hand, HandCoins, HandHeart,
  Headphones, HeartHandshake, HeartPulse, House, IceCreamCone, KeyRound, Landmark, Languages, Laptop, Luggage, Map,
  Milk, Monitor, Mountain, Music, Package, Palette, PartyPopper, PawPrint, Pen, Percent, Phone, PiggyBank, Pill,
  Pizza, Plane, Plug, Popcorn, Presentation, Receipt, RotateCcw, Router, Sandwich, Scale, School, Scissors, Shapes,
  Shield, ShieldCheck, Shirt, ShoppingBag, ShoppingBasket, Smartphone, Sofa, Sparkles, SquareParking, Stamp,
  Stethoscope, Store, Tag, TestTube, Ticket, ToyBrick, Train, TrainFront, TrendingDown, TrendingUp, Trophy, Truck, Users, Utensils,
  UtensilsCrossed, Watch, Wrench, Zap, type LucideIcon,
  Apple, Bath, Book, Calendar, Camera, Cat, Cigarette, Dog, Droplets, Fish, Handshake, Heart, Hotel, Lightbulb, ShoppingCart, Sprout, Tv, Umbrella, Wallet, Wifi,
  UserRound, Smile, Flag, Rocket,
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
  Stethoscope, Store, Tag, TestTube, Ticket, ToyBrick, Train, TrainFront, TrendingDown, TrendingUp, Trophy, Truck, Users, Utensils,
  UtensilsCrossed, Watch, Wrench, Zap,
  Apple, Bath, Book, Calendar, Camera, Cat, Cigarette, Dog, Droplets, Fish, Handshake, Heart, Hotel, Lightbulb, ShoppingCart, Sprout, Tv, Umbrella, Wallet, Wifi,
  UserRound, Smile, Flag, Rocket,
};

/** Icons offered when the user creates or edits a category (main or sub): every icon the app has. */
const NOT_PICKABLE = new Set(['ArrowLeftRight', 'RotateCcw', 'CircleEllipsis']);
export const PICKABLE_ICONS = Object.keys(ICONS).filter((n) => !NOT_PICKABLE.has(n));

/** The icon in its box, in the category's own colour (lib/cat-color.ts). */
export const CatBadge = ({ name, color, small }: { name?: string; color: string; small?: boolean }) => (
  <span className={'cat-icon is-hue' + (small ? ' is-small' : '')} style={{ '--hue': color } as CSSProperties}><CatIcon name={name} size={small ? 18 : 20} /></span>
);

export function CatIcon({ name, size = 20 }: { name?: string; size?: number }) {
  const Icon = (name && ICONS[name]) || Tag;
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}
