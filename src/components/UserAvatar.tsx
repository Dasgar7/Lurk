import React, { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';

interface UserAvatarProps {
  src?: string | null;
  fallbackSize?: number;
}

/** External OAuth photos (Google, GitHub) need a blank referrer or Safari/Chrome may block them. */
export const UserAvatar: React.FC<UserAvatarProps> = ({ src, fallbackSize = 16 }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) return <UserRound size={fallbackSize} />;

  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
};
