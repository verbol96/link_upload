import giftPhotos from './gift-certificate-photos.webp';
import './GiftCertificateCard.css';

export default function GiftCertificateCard({ amount, sender, message }) {
    return (
        <article className="gift-certificate-card">
            <div className="gift-certificate-copy">
                <h3 className="gift-certificate-title">Подарочный сертификат</h3>
                <p className="gift-certificate-value">{amount} <span>р</span></p>
                {sender && <p className="gift-certificate-sender">От: <span>{sender}</span></p>}
                {message && <p className="gift-certificate-message">{message}</p>}
            </div>
            <img className="gift-certificate-art" src={giftPhotos}
                alt="" width={480} height={480} loading="lazy" decoding="async" />
        </article>
    );
}
