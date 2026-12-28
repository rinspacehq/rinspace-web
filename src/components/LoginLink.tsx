import { Link, useLocation, type LinkProps } from 'react-router-dom';
import { requestAuthDialog } from '@/utils/authDialog';

/** Keep the current reading position, including a chapter hash or a search filter. */
export default function LoginLink(props: Omit<LinkProps, 'to' | 'onClick'>) {
  const { pathname, search } = useLocation();
  return (
    <Link
      {...props}
      to={{ pathname, search, hash: '#login' }}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
            event.shiftKey || event.altKey || props.target === '_blank') return;
        event.preventDefault();
        requestAuthDialog();
      }}
    />
  );
}
