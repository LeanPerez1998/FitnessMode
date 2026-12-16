'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AuthCard } from '@/components/auth-card';
import { Button, Check, Field, Notice, useSubmit } from '@/components/ui';
import { api } from '@/lib/api';

export default function Register() {
  const [sentTo, setSentTo] = useState<string>();
  const form = useSubmit(async (d) => {
    const email = String(d.get('email'));
    await api('/auth/register', { name: d.get('name'), email, password: d.get('password'), terms: d.has('terms'), fitness: d.has('fitness') });
    setSentTo(email);
  });
  if (sentTo) return <AuthCard title="Revisá tu mail" intro={<>Mandamos un enlace a <strong>{sentTo}</strong>. Abrilo para confirmar tu cuenta.</>} footer={<Link href="/login">Ir a iniciar sesión</Link>} />;
  const f = form.fields;
  return (
    <AuthCard title="Creá tu cuenta" footer={<>¿Ya tenés cuenta? <Link href="/login">Iniciá sesión</Link></>}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Nombre" name="name" autoComplete="name" error={f.name} />
        <Field label="Mail" name="email" type="email" autoComplete="username" error={f.email} />
        <Field label="Contraseña" name="password" type="password" autoComplete="new-password" hint="Al menos 10 caracteres" error={f.password} />
        <div>
          <Check name="fitness" label="Estoy en condiciones de hacer actividad física." />
          {f.fitness && <small className="error">{f.fitness}</small>}
          <Check name="terms" label="Acepto los términos y la política de privacidad." />
          {f.terms && <small className="error">{f.terms}</small>}
        </div>
        <Button type="submit" busy={form.busy}>Crear cuenta</Button>
      </form>
    </AuthCard>
  );
}
