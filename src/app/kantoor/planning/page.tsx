import { Suspense } from 'react';
import PlanningScherm from './PlanningScherm';

export const metadata = { title: 'Planning · BBQ Architect' };

/** De kamer Planning, groot: vandaag, twee dagen, een week of een zelfgekozen periode. */
export default function PlanningPagina() {
    return <Suspense><PlanningScherm /></Suspense>;
}
