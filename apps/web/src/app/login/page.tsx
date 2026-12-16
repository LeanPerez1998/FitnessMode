'use client';
import type { Me } from '@fm/domain';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AuthCard } from '@/components/auth-card';
import { Button, Field, Notice, useSubmit } from '@/components/ui';
import { api, homeFor, useMe } from '@/lib/api';

export default function Login() {
  const { data, error, mutate } = useMe();
  const router = useRouter();
  const me = error?.status === 401 ? undefined : data;
  useEffect(() => {
    if (me?.mfa === 'ok') router.replace(homeFor(me));
  }, [me, router]);
  // No usar isLoading: se activa al volver a la ventana y borraría lo que la persona escribió.
  if ((!data && !error) || me?.mfa === 'ok') return null;
  if (me) return <SecondFactor me={me} onDone={() => mutate()} />;
  return <Password onDone={(m) => mutate(m, { revalidate: false })} />;
}

function Password({ onDone }: { onDone: (me: Me) => void }) {
  const form = useSubmit(async (d) => onDone(await api<Me>('/auth/login', { email: d.get('email'), password: d.get('password') })));
  return (
    <AuthCard title="Iniciá sesión" footer={<>¿Todavía no tenés cuenta? <Link href="/registro">Registrate</Link></>}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Mail" name="email" type="email" autoComplete="username" required error={form.fields.email} />
        <Field label="Contraseña" name="password" type="password" autoComplete="current-password" required error={form.fields.password} />
        <Button type="submit" busy={form.busy}>Entrar</Button>
        <Link href="/recuperar" style={{ textAlign: 'center' }}>Olvidé mi contraseña</Link>
      </form>
    </AuthCard>
  );
}

function SecondFactor({ me, onDone }: { me: Me; onDone: () => Promise<unknown> }) {
  const [setup, setSetup] = useState<{ secret: string; qr: string }>();
  const prepare = useSubmit(async () => setSetup(await api('/auth/mfa/setup', {})));
  const verify = useSubmit(async (d) => {
    await api('/auth/mfa/verify', { code: String(d.get('code')).replace(/\s/g, '') });
    await onDone();
  });
  const cancel = async () => {
    await api('/auth/logout', {}).catch(() => {});
    window.location.assign('/login');
  };
  if (me.mfa === 'setup' && !setup) {
    return (
      <AuthCard title="Protegé tu cuenta" intro="Para administrar FitnessMode necesitás un segundo paso al entrar: un código que cambia cada 30 segundos en tu teléfono.">
        <form className="stack" onSubmit={prepare.onSubmit}>
          {prepare.error && <Notice>{prepare.error}</Notice>}
          <p>Instalá Google Authenticator, Microsoft Authenticator o 1Password y seguí.</p>
          <Button type="submit" busy={prepare.busy}>Configurar ahora</Button>
          <Button kind="text" onClick={cancel}>Salir</Button>
        </form>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={setup ? 'Escaneá el código' : 'Código de verificación'} intro={setup ? 'Abrí la app de autenticación, escaneá y escribí los 6 números.' : 'Escribí los 6 números que muestra tu app de autenticación.'}>
      <form className="stack" onSubmit={verify.onSubmit} noValidate>
        {setup && <><img className="qr" src={setup.qr} width={220} height={220} alt="Código QR para la app de autenticación" /><small>¿No podés escanear? Escribí esta clave: <code style={{ overflowWrap: 'anywhere' }}>{setup.secret}</code></small></>}
        {verify.error && <Notice>{verify.error}</Notice>}
        <div className="code"><Field label="Código" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus error={verify.fields.code} /></div>
        <Button type="submit" busy={verify.busy}>Verificar</Button>
        <Button kind="text" onClick={cancel}>Usar otra cuenta</Button>
      </form>
    </AuthCard>
  );
}
