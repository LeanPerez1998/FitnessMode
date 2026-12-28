'use client';
import { useParams } from 'next/navigation';
import { ProgramEditor } from '@/components/programs';

export default function ProgramPage() {
  const { id } = useParams<{ id: string }>();
  return <ProgramEditor key={id} id={id} />;
}
