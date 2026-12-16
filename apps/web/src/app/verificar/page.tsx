'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AuthCard, useHashToken } from '@/components/auth-card';
import { Button, Notice, useSubmit } from '@/components/ui';
import { api } from '@/lib/api';

// Pide un toque: los antivirus de correo abren los enlaces solos y gastarían el token.
export default function Verify() {
  const token = useHashToken();
  const [done, setDone] = useState(false);
  const form = useSubmit(async () => {
    await api('/auth/verify-email', { token });
    setDone(true);
  });
  if (done) return <AuthCard title="Mail confirmado" intro="Ya podés entrar a FitnessMode." footer={<Link href="/login">Iniciar sesión</Link>} />;
  return (
    <AuthCard title="Confirmá tu mail" footer={<Link href="/login">Ir a iniciar sesión</Link>}>
      <form className="stack" onSubmit={form.onSubmit}>
        {form.error && <Notice>{form.error}</Notice>}
        <Button type="submit" busy={form.busy} disabled={!token}>Confirmar</Button>
      </form>
    </AuthCard>
  );
}
