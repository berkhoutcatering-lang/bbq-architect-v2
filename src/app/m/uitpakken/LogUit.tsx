'use client';
import Button from '@/components/Button';
import { useAuth } from '@/lib/AuthContext';

/** Wie alleen telt ziet geen menu. Daarom staat uitloggen hier, onder de lijst. */
export default function LogUit() {
    const { signOut } = useAuth();
    return <Button type="button" variant="ghost" style={{ marginTop: 24, minHeight: 44 }} onClick={() => void signOut()}>Uitloggen</Button>;
}
