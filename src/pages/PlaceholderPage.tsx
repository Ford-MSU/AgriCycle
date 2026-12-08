import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';

export const PlaceholderPage: React.FC = () => {
  const location = useLocation();
  const routeLabel = location.pathname.replace(/^\//, '').replace(/-/g, ' ');

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <Card className="max-w-md w-full text-center border-[#E2EAE3] bg-white">
        <CardContent className="pt-10 pb-10 flex flex-col items-center space-y-4">
          <div className="w-14 h-14 rounded-xl bg-[#EAF4EC] flex items-center justify-center text-[#006B45]">
            <Compass size={28} />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#1E3328]">
              Page Not Available
            </h2>
            <p className="text-sm text-[#64756A] leading-relaxed">
              {routeLabel
                ? `The requested path "${routeLabel}" is not part of your active role workspace or does not exist.`
                : 'The requested page is not available.'}
            </p>
          </div>
          <Link to="/" className="pt-2">
            <Button variant="primary" size="sm" icon={<ArrowLeft size={14} />}>
              Return to Dashboard
            </Button>
          </Link>
        </CardContent>
      </Card>
    </div>
  );
};
