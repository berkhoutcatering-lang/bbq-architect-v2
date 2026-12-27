'use client';

import { Printer } from 'lucide-react';
import Button from '@/components/Button';

export default function PrintKnop() {
    return <Button size="touch" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Print</Button>;
}
