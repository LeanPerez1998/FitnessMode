'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { homeFor, useMe } from '@/lib/api';

export default function Root() {
  const { data, error } = useMe();
  const router = useRouter();
  useEffect(() => {
    if (data) router.replace(homeFor(data));
    else if (error) router.replace('/login');
  }, [data, error, router]);
  return null;
}
