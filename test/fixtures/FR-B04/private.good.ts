await supabase.storage.createBucket('private-documents', { public: false, fileSizeLimit: '10MB' });
