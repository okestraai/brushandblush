import { Route } from 'react-router-dom';
import { CustomGuidePage } from './GuidePage';
import { CustomNewPage } from './NewUploadPage';
import { CustomUploadPage } from './UploadPage';
import { MyCustomDesignsPage } from './MyDesignsPage';
import { CustomDesignPage } from './CustomDesignPage';

/** Custom outline routes (flows/custom.md §1). Spread inside the app's <Routes>, like catalogRoutes(). */
export function customRoutes() {
  return (
    <>
      <Route path="custom" element={<CustomGuidePage />} />
      <Route path="custom/new" element={<CustomNewPage />} />
      <Route path="custom/uploads/:uploadId" element={<CustomUploadPage />} />
      <Route path="account/designs" element={<MyCustomDesignsPage />} />
      <Route path="account/designs/:designId" element={<CustomDesignPage />} />
    </>
  );
}
