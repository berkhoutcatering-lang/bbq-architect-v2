import { CalendarDays, CreditCard, Mail, Store, type LucideIcon } from 'lucide-react';
import type { DeurId } from '@/lib/kantoor/voordeur';

export const DEURICOON: Record<DeurId, LucideIcon> = { toonbank: Store, planning: CalendarDays, kassa: CreditCard, mail: Mail };
