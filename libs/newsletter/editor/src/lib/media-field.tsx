import { Drawer } from '@mui/material';
import type { CustomField } from '@puckeditor/core';
import type { FullImageFragment } from '@wepublish/editor/api';
import {
  ChooseEditImage,
  DRAWER_WIDTHS,
  ImageEditPanel,
  ImageSelectPanel,
} from '@wepublish/ui/editor';
import { useState } from 'react';
import { lookupImage, rememberImages } from './images';

const drawerPaper = {
  paper: {
    sx: {
      display: 'flex',
      flexDirection: 'column',
      width: DRAWER_WIDTHS.sm,
      maxWidth: '100vw',
    },
  },
} as const;

/**
 * Image field: pick from the media library, upload a new picture (dropped on
 * the field or in the library panel) or edit the picked one's title and credit.
 * The value stored is the image id alone; the mail asks the media server for a
 * format every client can read when it is rendered, the canvas reads the
 * picture from the image cache.
 */
export function MediaPicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
}) {
  const [panel, setPanel] = useState<'choose' | 'edit' | null>(null);

  const pick = (image: FullImageFragment) => {
    rememberImages([image]);
    setPanel(null);
    onChange(image.id);
  };

  return (
    <div
      role="group"
      aria-label={label}
    >
      <ChooseEditImage
        image={lookupImage(value)}
        disabled={false}
        maxHeight={160}
        openChooseModalOpen={() => setPanel('choose')}
        openEditModalOpen={value ? () => setPanel('edit') : undefined}
        removeImage={value ? () => onChange('') : undefined}
        onSelect={pick}
      />

      <Drawer
        anchor="right"
        slotProps={drawerPaper}
        open={panel === 'choose'}
        onClose={() => setPanel(null)}
      >
        <ImageSelectPanel
          onClose={() => setPanel(null)}
          onSelect={pick}
        />
      </Drawer>

      {value ?
        <Drawer
          anchor="right"
          slotProps={drawerPaper}
          open={panel === 'edit'}
          onClose={() => setPanel(null)}
        >
          <ImageEditPanel
            id={value}
            onClose={() => setPanel(null)}
            onSave={pick}
          />
        </Drawer>
      : null}
    </div>
  );
}

export function mediaField(label: string): CustomField<string> {
  return {
    type: 'custom',
    label,
    render: ({ value, onChange }) => (
      <MediaPicker
        value={value ?? ''}
        onChange={onChange}
        label={label}
      />
    ),
  };
}
