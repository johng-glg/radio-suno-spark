import { CLASS_PRESETS } from '@/lib/workout/presets';
import { Button } from '@/components/ui/button';

interface Props {
  /** the track's main class, which is never offered as an extra */
  primary: string;
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

/** Toggle buttons for the other classes a track also suits. */
export default function ClassTagPicker({ primary, value, onChange, disabled }: Props) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Also suits these classes">
      {CLASS_PRESETS.filter((p) => p.id !== primary).map((p) => {
        const on = value.includes(p.id);
        return (
          <Button key={p.id} type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} disabled={disabled}
            className="h-7 px-2 text-xs"
            onClick={() => onChange(on ? value.filter((c) => c !== p.id) : [...value, p.id])}>
            {p.label}
          </Button>
        );
      })}
    </div>
  );
}
