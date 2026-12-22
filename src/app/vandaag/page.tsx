import VandaagScherm from '@/components/dashboard/today/VandaagScherm';

export const metadata = { title: 'Penthouse · BBQ Architect' };

/** Je eigen dag: omzet, prio, planning en de souschef. Op de telefoon is dit ook het beginscherm. */
export default function VandaagPagina() {
    return <VandaagScherm />;
}
