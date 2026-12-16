'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AuthCard } from '@/components/auth-card';
import { Button, Field, Notice, useSubmit } from '@/components/ui';
import { api } from '@/lib/api';

export default function Forgot() {
  const [sent, setSent] = useState(false);
  const form = useSubmit(async (d) => {
    await api('/auth/forgot-password', { email: d.get('email') });
    setSent(true);
  });
  const footer = <Link href="/login">Volver a iniciar sesión</Link>;
  if (sent) return <AuthCard title="Revisá tu mail" intro="Si hay una cuenta con ese mail, vas a recibir un enlace para cambiar la contraseña. Vence en una hora." footer={footer} />;
  return (
    <AuthCard title="Recuperá tu acceso" intro="Escribí tu mail y te mandamos un enlace." footer={footer}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Mail" name="email" type="email" autoComplete="username" error={form.fields.email} />
        <Button type="submit" busy={form.busy}>Enviar enlace</Button>
      </form>
    </AuthCard>
  );
}
