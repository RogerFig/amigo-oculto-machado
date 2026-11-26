import { useEffect, useRef, useState, type ChangeEvent } from 'react';

const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
export const maxFamilyImageBytes = 2 * 1024 * 1024;

export function familyImageError(file: File): string | null {
  if (!allowedTypes.includes(file.type)) return 'Escolha uma imagem JPG, PNG ou WebP. SVG e GIF não são aceitos.';
  if (file.size > maxFamilyImageBytes) return 'A imagem deve ter no máximo 2 MB.';
  return null;
}

export function FamilyIdentity({ image, onImageChange, editable }: {
  image: string | null; onImageChange: (image: string | null) => void; editable: boolean;
}) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);

  function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const currentRequest = ++request.current;
    const validationError = familyImageError(file);
    setError(validationError || '');
    setLoading(false);
    if (validationError) return;
    setLoading(true);
    const reader = new FileReader();
    const fail = () => {
      if (request.current !== currentRequest) return;
      setLoading(false);
      setError('Não foi possível abrir essa imagem. Tente outro arquivo.');
    };
    reader.onerror = fail;
    reader.onload = () => {
      if (typeof reader.result !== 'string') return fail();
      const source = reader.result;
      const preview = new Image();
      preview.onerror = fail;
      preview.onload = () => {
        if (request.current !== currentRequest) return;
        setLoading(false);
        onImageChange(source);
      };
      preview.src = source;
    };
    reader.readAsDataURL(file);
  }

  return <section className="family-identity" aria-label="Identidade da família">
    <div className="family-heading">
      {image ? <img className="family-image" src={image} alt="Imagem da Família Oliveira" /> : <span className="family-image family-placeholder" aria-hidden="true">FO</span>}
      <div><span className="eyebrow">NOSSA FAMÍLIA</span><h2>Família Oliveira</h2><p>Um nome, muitas histórias.</p></div>
    </div>
    {editable && <details className="family-image-editor"><summary>Personalizar imagem da família</summary>
      <div className="image-editor-content">
        <label htmlFor="family-image">Imagem da família</label>
        <p id="family-image-help">Uma foto, logo ou brasão. JPG, PNG ou WebP, até 2 MB. Prévia local: nada é enviado ou salvo ao recarregar.</p>
        <input id="family-image" type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseImage} aria-describedby="family-image-help family-image-status" aria-invalid={Boolean(error)} />
        <p id="family-image-status" role="status">{loading ? 'Preparando a prévia…' : ''}</p>
        {error && <p role="alert" className="error">{error}</p>}
        {image && <button className="text-button" onClick={() => { request.current += 1; setLoading(false); onImageChange(null); setError(''); }}>Remover imagem</button>}
      </div>
    </details>}
  </section>;
}
