'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AuthCard, useHashToken } from '@/components/auth-card';
import { Button, Check, Field, Notice, useSubmit } from '@/components/ui';
import { api, type ApiError } from '@/lib/api';

export default function Activate() {
  const token = useHashToken();
  const [info, setInfo] = useState<{ email: string; needsFitness: boolean }>();
  const [bad, setBad] = useState<string>();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (token === undefined) return;
    api<{ email: string; needsFitness: boolean }>('/auth/invite-info', { token }).then(setInfo, (e: ApiError) =>
      setBad(e.code === 'INVALID' ? 'Falta una parte del enlace. Abrilo de nuevo desde el mail.' : e.message));
  }, [token]);
  const form = useSubmit(async (d) => {
    await api('/auth/activate', { token, name: d.get('name'), password: d.get('password'), terms: d.has('terms'), fitness: d.has('fitness') });
    setDone(true);
  });
  if (bad) return <AuthCard title="No pudimos abrir la invitación" footer={<Link href="/login">Ir a iniciar sesión</Link>}><Notice>{bad}</Notice><p className="muted">Pedile a quien te invitó que la reenvíe.</p></AuthCard>;
  if (done) return <AuthCard title="Tu cuenta está lista" intro={`Entrá con ${info?.email} y la contraseña que elegiste.`} footer={<Link href="/login">Iniciar sesión</Link>} />;
  if (!info) return null;
  const f = form.fields;
  return (
    <AuthCard title="Activá tu cuenta" intro={<>Vas a entrar con <strong>{info.email}</strong>.</>}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Nombre" name="name" autoComplete="name" error={f.name} />
        <Field label="Contraseña" name="password" type="password" autoComplete="new-password" hint="Al menos 10 caracteres" error={f.password} />
        <div>
          {info.needsFitness && <Check name="fitness" label="Estoy en condiciones de hacer actividad física." />}
          <Check name="terms" label="Acepto los términos y la política de privacidad." />
          {f.terms && <small className="error">{f.terms}</small>}
        </div>
        <Button type="submit" busy={form.busy}>Activar cuenta</Button>
      </form>
    </AuthCard>
  );
}
