'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AuthCard, useHashToken } from '@/components/auth-card';
import { Button, Field, Notice, useSubmit } from '@/components/ui';
import { api } from '@/lib/api';

export default function Reset() {
  const token = useHashToken();
  const [done, setDone] = useState(false);
  const form = useSubmit(async (d) => {
    await api('/auth/reset-password', { token, password: d.get('password') });
    setDone(true);
  });
  if (done) return <AuthCard title="Contraseña cambiada" intro="Cerramos tus otras sesiones. Entrá con la contraseña nueva." footer={<Link href="/login">Iniciar sesión</Link>} />;
  return (
    <AuthCard title="Elegí una contraseña nueva" footer={<Link href="/recuperar">Pedir otro enlace</Link>}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Contraseña nueva" name="password" type="password" autoComplete="new-password" hint="Al menos 10 caracteres" error={form.fields.password} />
        <Button type="submit" busy={form.busy} disabled={!token}>Guardar</Button>
      </form>
    </AuthCard>
  );
}
